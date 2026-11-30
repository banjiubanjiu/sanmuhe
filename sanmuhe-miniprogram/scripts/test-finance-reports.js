const assert = require("assert");
const {
  buildMemberFinanceReport,
  buildWechatCashbookReport,
  estimateSettlement
} = require("../cloudfunctions/manageOperations/financeReports");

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

console.log("finance reports regression: ok");
