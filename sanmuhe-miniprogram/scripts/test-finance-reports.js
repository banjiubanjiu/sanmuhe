const assert = require("assert");
const path = require("path");
const { pathToFileURL } = require("url");
const {
  buildMemberFinanceReport,
  buildWechatCashbookReport,
  buildMonthlyReconciliationSummary,
  estimateSettlement
} = require("../cloudfunctions/manageOperations/financeReports");
const {
  parseFundFlowBillCsv,
  parseTradeBillCsv,
  buildSettlementPatchesFromBills
} = require("../cloudfunctions/manageOperations/wechatBillSync");

// 1. 验证到账月份推算：9.28 + 2天 = 9.30（9月），9.29 + 2天 = 10.01（10月），快递 T+10
{
  const r1 = estimateSettlement({ paidAt: "2026-09-29T10:00:00+08:00" }, "recharge");
  assert.strictEqual(r1.estimatedDate, "2026-10-01");
  assert.strictEqual(r1.estimatedMonth, "2026-10");

  const r2 = estimateSettlement({ paidAt: "2026-09-26T10:00:00+08:00" }, "recharge");
  assert.strictEqual(r2.estimatedDate, "2026-09-28");
  assert.strictEqual(r2.estimatedMonth, "2026-09");

  const o1 = estimateSettlement(
    { paidAt: "2026-09-22T12:00:00+08:00", deliveryMethod: "shipping" },
    "order"
  );
  assert.strictEqual(o1.estimatedDate, "2026-10-02");
  assert.strictEqual(o1.estimatedMonth, "2026-10");
}

// 2. 验证历史月末余额回溯 + 多笔消费展开 + 商品成本回退/人工覆盖
{
  const members = [
    { _id: "m1", _openid: "o1", name: "小零", createdAt: "2026-08-26T09:00:00+08:00", status: "active" },
    { _id: "m2", _openid: "o2", name: "小燕", createdAt: "2026-10-10T09:00:00+08:00", status: "active" }
  ];
  // 小零：8.26 充 500 送 100（实得 600），8.27 消费 520（剩 80 = 66.67 + 13.33），
  //       9.28 再充 500 送 100（680 = 566.67 + 113.33），10.02 消费 500（剩 180 = 150 + 30）
  // 当前钱包为 10 月后余额：18000 / 15000 / 3000
  const wallets = [
    { _id: "w1", _openid: "o1", memberId: "m1", balanceFen: 18000, principalBalanceFen: 15000, bonusBalanceFen: 3000 },
    { _id: "w2", _openid: "o2", memberId: "m2", balanceFen: 22200, principalBalanceFen: 18500, bonusBalanceFen: 3700 }
  ];
  const recharges = [
    { _id: "rc1", _openid: "o1", memberId: "m1", payStatus: "paid", principalFen: 50000, bonusFen: 10000, creditFen: 60000, payAmountFen: 50000, paidAt: "2026-08-26T10:00:00+08:00", transactionId: "tx1" },
    { _id: "rc2", _openid: "o1", memberId: "m1", payStatus: "paid", principalFen: 50000, bonusFen: 10000, creditFen: 60000, payAmountFen: 50000, paidAt: "2026-09-28T10:00:00+08:00", transactionId: "tx2" },
    { _id: "rc3", _openid: "o2", memberId: "m2", payStatus: "paid", principalFen: 50000, bonusFen: 10000, creditFen: 60000, payAmountFen: 50000, paidAt: "2026-10-10T10:00:00+08:00", transactionId: "tx3" }
  ];
  const ledger = [
    { _id: "l1", _openid: "o1", walletId: "w1", type: "recharge", status: "posted", amountFen: 60000, principalFen: 50000, bonusFen: 10000, createdAt: "2026-08-26T10:00:00+08:00" },
    { _id: "l2", _openid: "o1", walletId: "w1", type: "order_payment", status: "posted", amountFen: -52000, principalFen: -43333, bonusFen: -8667, createdAt: "2026-08-27T14:00:00+08:00" },
    { _id: "l3", _openid: "o1", walletId: "w1", type: "recharge", status: "posted", amountFen: 60000, principalFen: 50000, bonusFen: 10000, createdAt: "2026-09-28T10:00:00+08:00" },
    { _id: "l4", _openid: "o1", walletId: "w1", type: "order_payment", status: "posted", amountFen: -50000, principalFen: -41667, bonusFen: -8333, createdAt: "2026-10-02T14:00:00+08:00" },
    { _id: "l5", _openid: "o2", walletId: "w2", type: "recharge", status: "posted", amountFen: 60000, principalFen: 50000, bonusFen: 10000, createdAt: "2026-10-10T10:00:00+08:00" },
    { _id: "l6", _openid: "o2", walletId: "w2", type: "order_payment", status: "posted", amountFen: -30000, principalFen: -25000, bonusFen: -5000, createdAt: "2026-10-11T14:00:00+08:00" },
    { _id: "l7", _openid: "o2", walletId: "w2", type: "balance_adjustment", status: "posted", amountFen: -7800, principalFen: -6500, bonusFen: -1300, productSummary: "茶饮大红袍", teaCostYuan: 8, createdAt: "2026-10-12T15:00:00+08:00" }
  ];
  const orders = [
    {
      _id: "ord1", _openid: "o1", orderNo: "SMH1", payStatus: "paid", payMode: "balance", status: "已完成",
      total: 520, paidAt: "2026-08-27T14:00:00+08:00",
      items: [{ id: "tea-gx", type: "tea", name: "贡香", quantity: 2, options: { unit: "罐" } }]
    },
    {
      _id: "ord2", _openid: "o2", orderNo: "SMH2", payStatus: "paid", payMode: "balance", status: "已完成",
      total: 300, paidAt: "2026-10-11T14:00:00+08:00",
      items: [{ id: "tea-dhp", type: "tea", name: "有机大红袍", quantity: 10, teaCostYuan: 12, lineTeaCostYuan: 120, options: { unit: "泡" } }]
    },
    // 微信直付订单（应进出纳日记账，不进会员余额消费）
    {
      _id: "ord3", _openid: "o1", orderNo: "SMH3", payStatus: "paid", payMode: "wechat", status: "已完成",
      total: 500, paidAt: "2026-10-27T10:00:00+08:00", deliveryMethod: "pickup", transactionId: "tx_ord3",
      items: [{ id: "tea-bc", type: "tea", name: "白茶", quantity: 2, teaCostYuan: 111, lineTeaCostYuan: 222, options: { unit: "罐" } }]
    }
  ];
  const teaProducts = [
    { id: "tea-gx", name: "贡香", teaCostYuan: 130, specs: [{ label: "罐", price: 260, teaCostYuan: 130 }] }
  ];
  const overrides = [
    { key: "recharge:rc2", settlementMonth: "2026-10", settlementDate: "2026-10-11" }
  ];

  const report = buildMemberFinanceReport({
    members, wallets, recharges, ledger, orders, reservations: [],
    teaProducts, drinks: [], giftBoxPlans: [], overrides,
    startMonth: "2026-08", endMonth: "2026-10"
  });

  assert.deepStrictEqual(report.months, ["2026-08", "2026-09", "2026-10"]);
  const m1 = report.members[0];
  assert.strictEqual(m1.memberNo, 1);
  // 8 月末余额回溯精确还原：80 / 66.67 / 13.33
  assert.deepStrictEqual(m1.months["2026-08"].endBalance, { balance: 80, principalBalance: 66.67, bonusBalance: 13.33 });
  // 8 月历史订单自动回查商品库成本：130 * 2 = 260
  assert.strictEqual(m1.months["2026-08"].consumptions[0].teaCostYuan, 260);
  assert.strictEqual(m1.months["2026-08"].consumptions[0].costSource, "catalog");
  // 9 月充值到账月份应用人工覆盖为 2026-10
  assert.strictEqual(m1.months["2026-09"].recharges[0].settlementMonth, "2026-10");
  // 9 月末余额：680 / 566.67 / 113.33
  assert.deepStrictEqual(m1.months["2026-09"].endBalance, { balance: 680, principalBalance: 566.67, bonusBalance: 113.33 });

  // 小燕 8 月未入会，余额为空；10 月有 2 笔消费（订单 300 + 手动扣款 78）
  const m2 = report.members[1];
  assert.strictEqual(m2.months["2026-08"].endBalance, null);
  assert.strictEqual(m2.months["2026-10"].consumptions.length, 2);
  assert.strictEqual(m2.months["2026-10"].consumptions[0].teaCostYuan, 120);
  assert.strictEqual(m2.months["2026-10"].consumptions[1].amount, 78);
  assert.strictEqual(m2.months["2026-10"].consumptions[1].teaCostYuan, 8);
  assert.deepStrictEqual(m2.months["2026-10"].endBalance, { balance: 222, principalBalance: 185, bonusBalance: 37 });

  // 3. 验证微信小程序出纳日记账（只含微信支付，不含余额支付）
  const cashbook = buildWechatCashbookReport({
    members, recharges, orders, reservations: [],
    teaProducts, drinks: [], giftBoxPlans: [], overrides,
    month: "2026-10", dateField: "settlement", openingBalanceYuan: 1000, wechatFeeRatePercent: 0.54
  });
  // 10 月应包含：rc2(覆盖到账10-11, 500)、rc3(10-10+2=10-12, 500)、ord3(10-27+2=10-29, 500)
  assert.strictEqual(cashbook.rows.length, 3);
  assert.strictEqual(cashbook.rows[0].date, "2026-10-11");
  assert.strictEqual(cashbook.rows[0].grossYuan, 500);
  assert.strictEqual(cashbook.rows[0].feeYuan, 2.7);
  assert.strictEqual(cashbook.rows[0].incomeYuan, 497.3);
  assert.strictEqual(cashbook.rows[0].balanceYuan, 1497.3);
  assert.strictEqual(cashbook.rows[2].summary, "会员购买茶叶");
  assert.strictEqual(cashbook.rows[2].teaCostYuan, 222);
  assert.strictEqual(cashbook.summary.totalIncomeYuan, 1491.9);
  assert.strictEqual(cashbook.summary.totalFeeYuan, 8.1);

  // 4. 验证茶事活动报名（余额支付进会员信息表，微信支付/退款进出纳日记账）
  const signups = [
    {
      _id: "sg1", _openid: "o2", signupNo: "EVT1", title: "养心茶会", name: "小燕",
      status: "已确认", payStatus: "paid", payMode: "balance", price: 68, total: 68,
      paidAt: "2026-10-15T10:00:00+08:00"
    },
    {
      _id: "sg2", _openid: "o1", signupNo: "EVT2", title: "时令茶会", name: "小零",
      status: "已确认", payStatus: "paid", payMode: "wechat", price: 128, total: 128,
      paidAt: "2026-10-16T10:00:00+08:00", transactionId: "tx_ev2"
    }
  ];
  const memberWithEvent = buildMemberFinanceReport({
    members, wallets, recharges, ledger, orders, reservations: [], signups,
    teaProducts, drinks: [], giftBoxPlans: [], overrides,
    startMonth: "2026-10", endMonth: "2026-10"
  });
  const m2Oct = memberWithEvent.members[1].months["2026-10"].consumptions;
  assert.strictEqual(m2Oct.some((c) => c.sourceType === "signup" && c.amount === 68), true);

  const cashbookWithEvent = buildWechatCashbookReport({
    members, recharges, orders, reservations: [], signups,
    teaProducts, drinks: [], giftBoxPlans: [], overrides,
    month: "2026-10", dateField: "settlement", openingBalanceYuan: 0, wechatFeeRatePercent: 0.54
  });
  assert.strictEqual(cashbookWithEvent.rows.some((r) => r.sourceType === "signup" && r.grossYuan === 128), true);
}

// 5. 验证部分退款 / paid_retained / 大写 refundStatus / refundAmount / 退款退手续费 / 排除非微信预约
{
  const reservations = [
    // 微信部分退款预约（总价 200，退 80，payStatus=partial_refunded, refundStatus=SUCCESS, refundAmount=80）
    {
      _id: "res_partial", _openid: "o1", reservationNo: "R1", roomName: "听竹", day: "2026-10-12", time: "14:00",
      payMode: "wechat", payStatus: "partial_refunded", refundStatus: "SUCCESS",
      total: 200, refundAmount: 80, transactionId: "tx_r1",
      paidAt: "2026-10-10T10:00:00+08:00", refundedAt: "2026-10-11T12:00:00+08:00"
    },
    // 超时取消保留不退款预约（payStatus=paid_retained，必须计入收入且不产生退款行）
    {
      _id: "res_retained", _openid: "o1", reservationNo: "R2", roomName: "观云", day: "2026-10-15", time: "15:00",
      payMode: "wechat", payStatus: "paid_retained", status: "已取消",
      total: 150, transactionId: "tx_r2", paidAt: "2026-10-13T10:00:00+08:00"
    },
    // 线下手动预约（无 transactionId、payMode=manual），严禁混入微信出纳账
    {
      _id: "res_manual", _openid: "o1", reservationNo: "R3", roomName: "清风", day: "2026-10-16", time: "10:00",
      payMode: "manual", payStatus: "paid", status: "已完成",
      total: 300, paidAt: "2026-10-14T10:00:00+08:00"
    },
    // 全额退款预约（200 收入扣 1.08 手续费 = 198.92；全退退回 1.08 手续费，净支出 198.92，净结余 0）
    {
      _id: "res_fullref", _openid: "o1", reservationNo: "R4", roomName: "松韵", day: "2026-10-20", time: "14:00",
      payMode: "wechat", payStatus: "refunded", refundStatus: "SUCCESS", status: "已取消",
      total: 200, refundAmount: 200, transactionId: "tx_r4",
      paidAt: "2026-10-18T10:00:00+08:00", refundedAt: "2026-10-19T12:00:00+08:00"
    }
  ];

  const cb = buildWechatCashbookReport({
    members: [], recharges: [], orders: [], reservations, signups: [],
    teaProducts: [], drinks: [], giftBoxPlans: [], overrides: [],
    month: "2026-10", dateField: "settlement", openingBalanceYuan: 0, wechatFeeRatePercent: 0.54
  });

  // 应有：3 笔微信预约收入 + 2 笔退款支出 = 5 行（res_manual 被排除）
  assert.strictEqual(cb.rows.length, 5);
  assert.strictEqual(cb.rows.some((r) => r.sourceId === "res_manual"), false);
  assert.strictEqual(cb.rows.some((r) => r.sourceId === "res_retained" && r.grossYuan === 150), true);

  const partialRefundRow = cb.rows.find((r) => r.overrideKey === "refund_reservation:res_partial");
  assert.ok(partialRefundRow);
  // 80 * 0.54% = 0.43 -> 净退款支出 79.57，手续费冲回 -0.43
  assert.strictEqual(partialRefundRow.feeYuan, -0.43);
  assert.strictEqual(partialRefundRow.expenseYuan, 79.57);

  const fullRefundRow = cb.rows.find((r) => r.overrideKey === "refund_reservation:res_fullref");
  assert.ok(fullRefundRow);
  assert.strictEqual(fullRefundRow.feeYuan, -1.08);
  assert.strictEqual(fullRefundRow.expenseYuan, 198.92);
}

// 6. 验证会员信息表：手动增加余额 + 余额支付预约退款 + 月末勾稽差额为 0
{
  const members = [{ _id: "m10", _openid: "o10", name: "阿茶", createdAt: "2026-10-01T09:00:00+08:00", status: "active" }];
  // 10.02 充 500 送 100 (+600) -> 10.03 后台手动赠送 +50 -> 10.05 预约余额付 200 (-200) -> 10.06 预约部分退款 +80 -> 余额 530
  const wallets = [{ _id: "w10", _openid: "o10", memberId: "m10", balanceFen: 53000, principalBalanceFen: 40000, bonusBalanceFen: 13000 }];
  const recharges = [{ _id: "rc10", _openid: "o10", memberId: "m10", payStatus: "paid", principalFen: 50000, bonusFen: 10000, creditFen: 60000, paidAt: "2026-10-02T10:00:00+08:00" }];
  const reservations = [{
    _id: "res10", _openid: "o10", reservationNo: "R10", roomName: "听竹", day: "2026-10-08",
    payMode: "balance", payStatus: "partial_refunded", refundStatus: "SUCCESS",
    total: 200, refundAmount: 80, paidAt: "2026-10-05T10:00:00+08:00", refundedAt: "2026-10-06T10:00:00+08:00"
  }];
  const ledger = [
    { _id: "l10_1", _openid: "o10", walletId: "w10", type: "wechat_recharge", status: "posted", amountFen: 60000, principalFen: 50000, bonusFen: 10000, createdAt: "2026-10-02T10:00:00+08:00" },
    { _id: "l10_2", _openid: "o10", walletId: "w10", type: "balance_adjustment", direction: "credit", status: "posted", amountFen: 5000, principalFen: 0, bonusFen: 5000, reason: "门店补偿", createdAt: "2026-10-03T10:00:00+08:00" },
    { _id: "l10_3", _openid: "o10", walletId: "w10", type: "reservation_payment", status: "posted", amountFen: -20000, principalFen: -16667, bonusFen: -3333, createdAt: "2026-10-05T10:00:00+08:00" },
    { _id: "l10_4", _openid: "o10", walletId: "w10", type: "reservation_refund", status: "posted", amountFen: 8000, principalFen: 6667, bonusFen: 1333, reason: "预约部分退款", createdAt: "2026-10-06T10:00:00+08:00" }
  ];

  const rep = buildMemberFinanceReport({
    members, wallets, recharges, ledger, orders: [], reservations, signups: [],
    teaProducts: [], drinks: [], giftBoxPlans: [], overrides: [],
    startMonth: "2026-10", endMonth: "2026-10"
  });
  const oct = rep.members[0].months["2026-10"];
  // 充值本金 500，实际增额 600 + 50 = 650；消费 200 - 80 = 120；期末 530；650 - 120 === 530，勾稽差额为 0
  assert.strictEqual(rep.summary.totalRechargePrincipal, 500);
  assert.strictEqual(rep.summary.totalActualCredit, 650);
  assert.strictEqual(rep.summary.totalConsumption, 120);
  assert.strictEqual(rep.summary.endingBalance, 530);
  assert.strictEqual(rep.summary.reconciliationDiffCount, 0);
  assert.strictEqual(oct.reconciliationDiff, 0);
}

// 7. 验证 analytics.js：北京时间跨午夜归属 + 茶室/活动并入营收 + 退款按退款日扣减 + 热门商品占比不超 100%
{
  const { buildAnalytics, dateKey } = require("../cloudfunctions/manageOperations/analytics");
  // UTC 2026-11-30 16:30:00 === 北京时间 2026-12-01 00:30:00
  assert.strictEqual(dateKey("2026-11-30T16:30:00.000Z"), "2026-12-01");

  const analytics = buildAnalytics({
    orders: [
      {
        _id: "o_a1", payStatus: "paid", status: "已完成", bizType: "retail",
        total: 100, // 折后 100，商品原价小计 150
        paidAt: "2026-11-30T16:30:00.000Z", // 北京时间 12-01
        items: [
          { name: "白茶", type: "tea", quantity: 1, lineTotal: 90 },
          { name: "红茶", type: "tea", quantity: 1, lineTotal: 60 }
        ]
      }
    ],
    reservations: [
      {
        _id: "r_a1", payStatus: "partial_refunded", status: "已取消",
        total: 200, refundAmount: 50,
        createdAt: "2026-11-30T17:00:00.000Z",
        paidAt: "2026-11-30T17:00:00.000Z", // 北京时间 12-01
        refundedAt: "2026-12-01T02:00:00.000Z" // 北京时间 12-01
      }
    ],
    signups: [
      {
        _id: "s_a1", payStatus: "paid", status: "已确认",
        total: 80, createdAt: "2026-12-01T03:00:00.000Z", paidAt: "2026-12-01T03:00:00.000Z"
      }
    ],
    rangeDays: 7,
    now: new Date("2026-12-01T04:00:00.000Z") // 北京时间 2026-12-01 12:00
  });

  // 总毛营收 = 100 + 200 + 80 = 380；退款 = 50；净营收 = 330
  assert.strictEqual(analytics.summary.grossRevenue, 380);
  assert.strictEqual(analytics.summary.refunds, 50);
  assert.strictEqual(analytics.summary.revenue, 330);
  // 渠道包含零售茶品、茶室预约、茶事活动
  assert.strictEqual(analytics.channels.some((c) => c.key === "reservation" && c.amount === 200), true);
  assert.strictEqual(analytics.channels.some((c) => c.key === "event" && c.amount === 80), true);
  // 商品占比之和应为 60% + 40% = 100%（不会因为优惠券超过 100%）
  const shareSum = analytics.topItems.reduce((s, i) => s + i.share, 0);
  assert.strictEqual(shareSum, 100);
}

// 8. 验证月度三表总勾稽 + 客户/凭证/潜在冻结字段 + 勾稽差额定位
{
  const members = [
    { _id: "m20", _openid: "o20", name: "林清", phone: "13800138000", cardNo: "SMH 000020", createdAt: "2026-09-01T09:00:00+08:00", status: "active" }
  ];
  // 9 月充 500 送 100 (+600)，10 月余额买茶 200 (-200)，10 月微信直付买茶 300（未上传发货 -> 潜在冻结）
  const wallets = [{ _id: "w20", _openid: "o20", memberId: "m20", balanceFen: 40000, principalBalanceFen: 33333, bonusBalanceFen: 6667 }];
  const recharges = [
    { _id: "rc20", _openid: "o20", memberId: "m20", orderNo: "RC20", payStatus: "paid", principalFen: 50000, bonusFen: 10000, creditFen: 60000, payAmountFen: 50000, transactionId: "tx_rc20", wxShippingUploaded: true, paidAt: "2026-09-10T10:00:00+08:00" }
  ];
  const ledger = [
    { _id: "l20_1", _openid: "o20", walletId: "w20", type: "wechat_recharge", status: "posted", amountFen: 60000, principalFen: 50000, bonusFen: 10000, createdAt: "2026-09-10T10:00:00+08:00" },
    { _id: "l20_2", _openid: "o20", walletId: "w20", type: "order_payment", status: "posted", amountFen: -20000, principalFen: -16667, bonusFen: -3333, createdAt: "2026-10-05T14:00:00+08:00" }
  ];
  const orders = [
    { _id: "o20_bal", _openid: "o20", orderNo: "SMH20B", payMode: "balance", payStatus: "paid", status: "已完成", total: 200, paidAt: "2026-10-05T14:00:00+08:00", items: [{ id: "t1", type: "tea", name: "白茶", quantity: 1, lineTeaCostYuan: 80 }] },
    { _id: "o20_wx", _openid: "o20", orderNo: "SMH20W", payMode: "wechat", payStatus: "paid", status: "已付款", deliveryMethod: "onsite", bizType: "onsite", consignee: "到店顾客", phone: "现场", total: 300, transactionId: "tx_o20w", wxShippingUploaded: false, paidAt: "2026-10-12T10:00:00+08:00", items: [{ id: "d1", type: "drink", name: "大红袍", quantity: 2, lineTeaCostYuan: 30 }] }
  ];

  const overview = buildMonthlyReconciliationSummary({
    members, wallets, recharges, ledger, orders, reservations: [], signups: [],
    teaProducts: [], drinks: [], giftBoxPlans: [], overrides: [],
    month: "2026-10", wechatFeeRatePercent: 0.54
  });

  // 微信直付 300，手续费 1.62，净入账 298.38，且标记 1 笔潜在冻结
  assert.strictEqual(overview.wechatCash.directConsumeGrossYuan, 300);
  assert.strictEqual(overview.wechatCash.feeNetYuan, 1.62);
  assert.strictEqual(overview.wechatCash.netCashPaidYuan, 298.38);
  assert.strictEqual(overview.wechatCash.potentialFrozenCount, 1);
  assert.strictEqual(overview.wechatCash.potentialFrozenYuan, 300);
  // 储值期初 600，消费 200，期末 400，钱包平账
  assert.strictEqual(overview.memberLiability.openingBalanceYuan, 600);
  assert.strictEqual(overview.memberLiability.balanceConsumeNetYuan, 200);
  assert.strictEqual(overview.memberLiability.closingBalanceYuan, 400);
  assert.strictEqual(overview.checks.walletBalanced, true);
  // 权责净营收 = 微信直付 300 + 余额消费 200 = 500；成本 = 80 + 30 = 110；毛利 = 390
  assert.strictEqual(overview.accrualRevenue.netRevenueYuan, 500);
  assert.strictEqual(overview.accrualRevenue.totalCostYuan, 110);
  assert.strictEqual(overview.accrualRevenue.estimatedGrossProfitYuan, 390);
  assert.strictEqual(overview.checks.cashBridgeBalanced, true);
  assert.strictEqual(overview.checks.revenueBridgeBalanced, true);

  // 验证出纳日记账已自动补全会员姓名/手机号（替换掉「到店顾客 · 现场」）与潜在冻结标识
  const cb20 = buildWechatCashbookReport({
    members, recharges, orders, reservations: [], signups: [],
    teaProducts: [], drinks: [], giftBoxPlans: [], overrides: [],
    month: "2026-10", dateField: "paid", openingBalanceYuan: 0, wechatFeeRatePercent: 0.54
  });
  assert.strictEqual(cb20.rows.length, 1);
  assert.strictEqual(cb20.rows[0].customerName, "林清");
  assert.strictEqual(cb20.rows[0].customerPhone, "13800138000");
  assert.strictEqual(cb20.rows[0].isPotentialFrozen, true);
  assert.strictEqual(cb20.summary.unshippedWxCount, 1);
}

// 9. 验证微信商户平台账单 CSV 解析与自动对账（交易账单 + 资金账单）
(async () => {
  const reconcileMod = await import(pathToFileURL(path.resolve(__dirname, "../../admin-panel/admin-src/src/wechatBillReconcile.js")).href);
  const { parseWechatBillCsv, reconcileWechatBill } = reconcileMod;

  const tradeCsv = [
    "\uFEFF交易时间,公众账号ID,商户号,特约商户号,设备号,微信订单号,商户订单号,用户标识,交易类型,交易状态,付款银行,货币种类,应结订单金额,代金券金额,微信退款单号,商户退款单号,退款金额,充值券退款金额,退款类型,退款状态,商品名称,商户数据包,手续费,费率,订单金额,申请退款金额,费率备注",
    "`2026-10-12 10:00:00,`wx1,`mch1,`0,`,`4200001001,`SMH1001,`o1,`JSAPI,`SUCCESS,`OTHERS,`CNY,`500.00,`0.00,`0,`0,`0.00,`0.00,`,`,`禾煦会员充值,`,`3.00000,`0.60%,`500.00,`0.00,`",
    "`2026-10-13 11:00:00,`wx1,`mch1,`0,`,`4200009999,`SMH9999,`o9,`JSAPI,`SUCCESS,`OTHERS,`CNY,`88.00,`0.00,`0,`0,`0.00,`0.00,`,`,`线下收款,`,`0.53000,`0.60%,`88.00,`0.00,`",
    "总交易单数,应结订单总金额,申请退款总金额,充值券退款总金额,手续费总金额,订单总金额,申请退款总金额",
    "`2,`588.00,`0.00,`0.00,`3.53000,`588.00,`0.00"
  ].join("\n");

  const parsed = parseWechatBillCsv(tradeCsv);
  assert.strictEqual(parsed.billType, "trade");
  assert.strictEqual(parsed.entries.length, 2);

  const sysRows = [
    { overrideKey: "recharge:r1", sourceType: "recharge", orderNo: "SMH1001", transactionId: "4200001001", date: "2026-10-14", settlementDate: "2026-10-14", grossYuan: 500, feeYuan: 2.7, incomeYuan: 497.3, expenseYuan: 0 },
    { overrideKey: "order:o2", sourceType: "order", orderNo: "SMH1002", transactionId: "4200001002", date: "2026-10-15", settlementDate: "2026-10-15", grossYuan: 120, feeYuan: 0.65, incomeYuan: 119.35, expenseYuan: 0 }
  ];
  const res = reconcileWechatBill(parsed, sysRows);
  assert.strictEqual(res.matchedExact.length, 0);
  assert.strictEqual(res.matchedDiff.length, 1);
  assert.strictEqual(res.matchedDiff[0].billFee, 3);
  assert.strictEqual(res.patches.length, 1);
  assert.strictEqual(res.patches[0].feeYuan, 3);
  assert.strictEqual(res.patches[0].incomeYuan, 497);
  assert.strictEqual(res.wechatOnly.length, 1);
  assert.strictEqual(res.wechatOnly[0].orderNo, "SMH9999");
  assert.strictEqual(res.systemOnly.length, 1);
  assert.strictEqual(res.systemOnly[0].orderNo, "SMH1002");

  // 10. 验证 buildMemberFinanceReport 支持按精确日期区间（startDate / endDate）过滤与期末余额计算
  {
    const members = [{ _id: "md1", _openid: "od1", name: "测试茶客", createdAt: "2026-10-01T09:00:00+08:00", status: "active" }];
    const wallets = [{ _id: "wd1", _openid: "od1", memberId: "md1", balanceFen: 20000, principalBalanceFen: 16667, bonusBalanceFen: 3333 }];
    const recharges = [{ _id: "rcd1", _openid: "od1", memberId: "md1", payStatus: "paid", principalFen: 50000, bonusFen: 10000, creditFen: 60000, paidAt: "2026-10-05T10:00:00+08:00" }];
    const orders = [
      { _id: "od_1", _openid: "od1", orderNo: "O1", payStatus: "paid", payMode: "balance", status: "已完成", total: 100, paidAt: "2026-10-10T10:00:00+08:00", items: [] },
      { _id: "od_2", _openid: "od1", orderNo: "O2", payStatus: "paid", payMode: "balance", status: "已完成", total: 300, paidAt: "2026-10-20T10:00:00+08:00", items: [] }
    ];
    const ledger = [
      { _id: "ld1", _openid: "od1", walletId: "wd1", type: "wechat_recharge", status: "posted", amountFen: 60000, principalFen: 50000, bonusFen: 10000, createdAt: "2026-10-05T10:00:00+08:00" },
      { _id: "ld2", _openid: "od1", walletId: "wd1", type: "order_payment", status: "posted", amountFen: -10000, principalFen: -8333, bonusFen: -1667, createdAt: "2026-10-10T10:00:00+08:00" },
      { _id: "ld3", _openid: "od1", walletId: "wd1", type: "order_payment", status: "posted", amountFen: -30000, principalFen: -25000, bonusFen: -5000, createdAt: "2026-10-20T10:00:00+08:00" }
    ];
    const rep = buildMemberFinanceReport({
      members, wallets, recharges, ledger, orders, reservations: [], signups: [],
      teaProducts: [], drinks: [], giftBoxPlans: [], overrides: [],
      startDate: "2026-10-01", endDate: "2026-10-15"
    });
    assert.strictEqual(rep.startDate, "2026-10-01");
    assert.strictEqual(rep.endDate, "2026-10-15");
    assert.strictEqual(rep.summary.totalRechargePrincipal, 500);
    assert.strictEqual(rep.summary.totalConsumption, 100);
    assert.strictEqual(rep.summary.endingBalance, 500);
    assert.strictEqual(rep.summary.reconciliationDiffCount, 0);
  }

  // 11. 验证隐藏 0 充值会员，以及「一泡 / 单泡」规格别名成本匹配
  {
    const members = [
      { _id: "mz1", _openid: "oz1", name: "未充值用户", createdAt: "2026-10-01T09:00:00+08:00", status: "active" },
      { _id: "mz2", _openid: "oz2", name: "已充值花完", createdAt: "2026-10-02T09:00:00+08:00", status: "active" }
    ];
    const wallets = [
      { _id: "wz1", _openid: "oz1", memberId: "mz1", balanceFen: 0, principalBalanceFen: 0, bonusBalanceFen: 0 },
      { _id: "wz2", _openid: "oz2", memberId: "mz2", balanceFen: 0, principalBalanceFen: 0, bonusBalanceFen: 0 }
    ];
    const recharges = [
      { _id: "rcz2", _openid: "oz2", memberId: "mz2", payStatus: "paid", principalFen: 10000, bonusFen: 0, creditFen: 10000, paidAt: "2026-10-02T10:00:00+08:00" }
    ];
    const teaProducts = [
      { _id: "tp_alias", id: "tea-001", name: "有机红茶", specs: [{ label: "单泡", price: 10, teaCostYuan: 4 }] }
    ];
    const orders = [
      {
        _id: "oz_1", _openid: "oz2", orderNo: "OZ1", payStatus: "paid", payMode: "balance", status: "已完成", total: 100,
        paidAt: "2026-10-03T10:00:00+08:00",
        items: [{ id: "tea-001", type: "tea", name: "有机红茶", quantity: 10, options: { unit: "一泡" } }]
      }
    ];
    const ledger = [
      { _id: "lz1", _openid: "oz2", walletId: "wz2", type: "wechat_recharge", status: "posted", amountFen: 10000, principalFen: 10000, bonusFen: 0, createdAt: "2026-10-02T10:00:00+08:00" },
      { _id: "lz2", _openid: "oz2", walletId: "wz2", type: "order_payment", status: "posted", amountFen: -10000, principalFen: -10000, bonusFen: 0, createdAt: "2026-10-03T10:00:00+08:00" }
    ];
    const rep = buildMemberFinanceReport({
      members, wallets, recharges, ledger, orders, reservations: [], signups: [],
      teaProducts, drinks: [], giftBoxPlans: [], overrides: [],
      startDate: "2026-10-01", endDate: "2026-10-31"
    });
    assert.strictEqual(rep.members.length, 1);
    assert.strictEqual(rep.members[0].name, "已充值花完");
    assert.strictEqual(rep.members[0].memberNo, 1);
    assert.strictEqual(rep.summary.memberCount, 1);
    assert.strictEqual(rep.summary.totalTeaCost, 40);
  }

  // 12. 验证微信 APIv3 资金账单 + 交易账单解析、退款单号映射、手工覆盖保护
  {
    const fundCsv = [
      "记账时间,微信支付业务单号,资金流水单号,业务名称,业务类型,收支类型,收支金额(元),账户结余(元),资金变更提交申请人,备注,业务凭证号",
      "`2026-10-11 08:12:00,`4200002400111111111111111111,`F1001,`交易,`交易,`收入,`500.00,`1500.00,`system,`会员充值,`SMHR1001",
      "`2026-10-11 08:12:00,`4200002400111111111111111111,`F1002,`交易,`扣除交易手续费,`支出,`2.70,`1497.30,`system,`手续费,`SMHR1001",
      "`2026-10-11 12:00:00,`5030001111222233334444555566,`F1003,`退款,`退款,`支出,`386.00,`1111.30,`system,`全额退款,`RFD1001",
      "`2026-10-11 12:00:00,`5030001111222233334444555566,`F1004,`退款,`退还交易手续费,`收入,`2.08,`1113.38,`system,`退手续费,`RFD1001",
      "`2026-10-11 18:00:00,`W9999,`F1005,`提现,`提现,`支出,`1107.98,`5.40,`admin,`提现到基本户,`WD001",
      "资金流水总笔数,收入笔数,收入金额,支出笔数,支出金额",
      "`5,`2,`502.08,`3,`1496.68"
    ].join("\n");
    const tradeCsv = [
      "交易时间,公众账号ID,商户号,特约商户号,设备号,微信订单号,商户订单号,用户标识,交易类型,交易状态,付款银行,货币种类,应结订单金额,代金券金额,微信退款单号,商户退款单号,退款金额,充值券退款金额,退款类型,退款状态,商品名称,商户数据包,手续费,费率,订单金额,申请退款金额,费率备注",
      "`2026-10-11 12:00:00,`wx1,`mch1,`0,`,`4200002400222222222222222222,`SMH2002,`op1,`JSAPI,`REFUND,`OTHERS,`CNY,`0.00,`0.00,`5030001111222233334444555566,`RFD1001,`386.00,`0.00,`ORIGINAL,`SUCCESS,`礼盒,`,`-2.08,`0.54%,`0.00,`386.00,`"
    ].join("\n");

    const parsedFund = parseFundFlowBillCsv(fundCsv);
    const parsedTrade = parseTradeBillCsv(tradeCsv);
    assert.strictEqual(parsedFund.rows.length, 4);
    assert.strictEqual(parsedFund.withdrawals.length, 1);
    assert.strictEqual(parsedFund.withdrawals[0].amountYuan, 1107.98);
    assert.strictEqual(parsedTrade.rows.length, 1);

    const sysRecords = [
      { kind: "income", overrideKey: "recharge:rc1", transactionId: "4200002400111111111111111111", orderNo: "SMHR1001", grossYuan: 500 },
      { kind: "refund", overrideKey: "refund_order:ord2", transactionId: "4200002400222222222222222222", orderNo: "SMH2002", grossYuan: 386 }
    ];
    const plan = buildSettlementPatchesFromBills({
      fundRows: parsedFund.rows,
      tradeRows: parsedTrade.rows,
      systemRecords: sysRecords,
      existingOverrides: [{ key: "recharge:rc1", teaCostYuan: 0, updatedBy: "cost-backfill" }]
    });
    assert.strictEqual(plan.patches.length, 2);
    const rcPatch = plan.patches.find((p) => p.key === "recharge:rc1");
    assert.strictEqual(rcPatch.settlementDate, "2026-10-11");
    assert.strictEqual(rcPatch.settlementMonth, "2026-10");
    assert.strictEqual(rcPatch.feeYuan, 2.7);
    assert.strictEqual(rcPatch.incomeYuan, 497.3);

    const rfPatch = plan.patches.find((p) => p.key === "refund_order:ord2");
    assert.strictEqual(rfPatch.settlementDate, "2026-10-11");
    assert.strictEqual(rfPatch.feeYuan, -2.08);
    assert.strictEqual(rfPatch.expenseYuan, 383.92);

    // 验证管理员手工改过的到账日不会被自动覆盖
    const planLocked = buildSettlementPatchesFromBills({
      fundRows: parsedFund.rows,
      tradeRows: parsedTrade.rows,
      systemRecords: sysRecords,
      existingOverrides: [{ key: "recharge:rc1", settlementDate: "2026-10-15", updatedBy: "admin_user" }]
    });
    assert.strictEqual(planLocked.skippedManual.length, 1);
    assert.strictEqual(planLocked.patches.length, 1);

    // 验证资金账单退款为单行净额（无独立手续费行）时不重复扣除退还手续费
    const netRefundFundCsv = [
      "记账时间,微信支付业务单号,资金流水单号,业务名称,业务类型,收支类型,收支金额(元),账户结余(元),资金变更提交申请人,备注,业务凭证号",
      "`2026-09-25 14:00:00,`5030001111222233334444555566,`F2001,`退款,`退款,`支出,`383.92,`1113.38,`system,`净退,`RFD1001"
    ].join("\n");
    const planNetRefund = buildSettlementPatchesFromBills({
      fundRows: parseFundFlowBillCsv(netRefundFundCsv).rows,
      tradeRows: parsedTrade.rows,
      systemRecords: sysRecords,
      existingOverrides: []
    });
    assert.strictEqual(planNetRefund.patches.length, 1);
    assert.strictEqual(planNetRefund.patches[0].expenseYuan, 383.92);
    assert.strictEqual(planNetRefund.patches[0].feeYuan, -2.08);
  }

  console.log("finance, analytics & wechat-bill reconcile regression: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
