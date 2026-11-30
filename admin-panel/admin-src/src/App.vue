<script setup>
import { computed, h, markRaw, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import {
  BadgeDollarSign,
  Bell,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  CircleDollarSign,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Home,
  Menu,
  Package,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  TicketPercent,
  Upload,
  UserPlus,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  X
} from "@lucide/vue";
import { exportMemberFinanceXlsx, exportWechatCashbookXlsx } from "./financeExport";
import { parseWechatBillCsv, reconcileWechatBill } from "./wechatBillReconcile";

const CONFIG = {
  // 新小程序云环境（wx47e7cc7143682291）
  envId: "cloudbase-d2gq023qn50e9d82f",
  region: "ap-shanghai",
  // Publishable Key（客户端可发布密钥）；由 tcb env apikey create 生成
  accessKey: "eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJpc3MiOiJodHRwczovL2Nsb3VkYmFzZS1kMmdxMDIzcW41MGU5ZDgyZi5hcC1zaGFuZ2hhaS50Y2ItYXBpLnRlbmNlbnRjbG91ZGFwaS5jb20iLCJzdWIiOiJhbm9uIiwiYXVkIjoiY2xvdWRiYXNlLWQyZ3EwMjNxbjUwZTlkODJmIiwiZXhwIjo0MDg5MTM5NTE1LCJpYXQiOjE3ODU0NTYzMTUsIm5vbmNlIjoiRF94MTlmN1JTeU9NWEt4bkFwNDc1USIsImF0X2hhc2giOiJEX3gxOWY3UlN5T01YS3huQXA0NzVRIiwibmFtZSI6IkFub255bW91cyIsInNjb3BlIjoiYW5vbnltb3VzIiwicHJvamVjdF9pZCI6ImNsb3VkYmFzZS1kMmdxMDIzcW41MGU5ZDgyZiIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJ1c2VyX3R5cGUiOiIiLCJjbGllbnRfdHlwZSI6ImNsaWVudF91c2VyIiwiaXNfc3lzdGVtX2FkbWluIjpmYWxzZX0.Dh8LA8HsxhXV9zCMBPKvKNRpnbjEHGPZlnrZBiLaY4tLeyU5Pdy8UGMTk78tl-QBBmEZPH-hozCzweZC9IAlNWdIDmjNoN-R4G35f8lASt6cYMd4ypIHXkcjBYjDB6EnWL0Wq5muRAjEztKFFs-vdKvEpVaet2Vxr3dFWK7ElJWvRJOJveZ5TeNxkMWl7_ngmQhFFPN0E_g9lSB1S07i3HZ-2KrADw0aVAgJgKt28Lx0HuuQY_xpAnb971oeg0BWvkrajSslLq2hiEsu8gVUAfVVZbDVCXOo8y07OXeKY1J-j9vyj889kw0AvxwexSxlEr9JxFRF_69AbrLy1Pt9jg"
};

const PACKAGE_INFO = {
  appid: "wx47e7cc7143682291",
  sourceSizeLimit: "2MB",
  ignored: ["admin", "admin-src", "node_modules", "package-lock.json", "package.json", "vite.config.mjs"],
  requiredFunctions: [
    "getOpenId",
    "getCatalog",
    "listEvents",
    "listMyRecords",
    "memberCenter",
    "createOrder",
    "createPayment",
    "createReservation",
    "createEvent",
    "joinEvent",
    "manageCatalog",
    "serviceNotify",
    "releaseOrderLocks",
    "scheduledBackup",
    "seedDemoData",
    "cleanupSmokeData"
  ]
};

const SAVED_VIEWS_KEY = "hexu-admin-saved-views-v1";
const SAVED_VIEW_TABS = new Set(["catalog", "orders", "afterSales", "inventory", "reservations", "signups", "customers", "recharges", "content", "audit", "notifications"]);
const ORDER_ALERT_POLL_MS = 5000;
const ORDER_ALERT_SEEN_LIMIT = 200;
const ANALYTICS_RANGE_OPTIONS = [
  { days: 7, label: "近 7 天" },
  { days: 30, label: "近 30 天" },
  { days: 90, label: "近 90 天" }
];
const analyticsRangeDays = ref(30);

let cloudApp = null;
let cloudAuth = null;

const DetailRow = {
  props: {
    label: { type: String, required: true },
    value: { type: [String, Number], default: "" }
  },
  setup(props) {
    return () => h("div", { class: "detail-row" }, [
      h("span", props.label),
      h("strong", props.value || "-")
    ]);
  }
};

const EmptyState = {
  props: {
    title: { type: String, required: true },
    hint: { type: String, required: true },
    actionLabel: { type: String, default: "" }
  },
  emits: ["action"],
  setup(props, { emit }) {
    return () => h("div", { class: "empty-state rich-empty", role: "status" }, [
      h("strong", props.title),
      h("span", props.hint),
      props.actionLabel
        ? h("button", { class: "empty-action", type: "button", onClick: () => emit("action") }, props.actionLabel)
        : null
    ]);
  }
};

const navItems = [
  { key: "dashboard", label: "首页", icon: Home },
  { key: "reservations", label: "茶室预约", icon: CalendarCheck },
  { key: "signups", label: "茶事活动", icon: TicketPercent },
  { key: "orders", label: "订单管理", icon: ClipboardList },
  { key: "afterSales", label: "售后管理", icon: BadgeDollarSign },
  { key: "inventory", label: "库存流水", icon: Package },
  { key: "finance", label: "财务报表", icon: FileSpreadsheet },
  { key: "customers", label: "会员管理", icon: UserRound },
  { key: "recharges", label: "充值记录", icon: BadgeDollarSign },
  { key: "catalog", label: "商品中心", icon: Package },
  { key: "content", label: "内容管理", icon: FileText },
  { key: "analytics", label: "数据统计", icon: ChartNoAxesColumnIncreasing },
  { key: "audit", label: "审计日志", icon: FileText },
  { key: "notifications", label: "通知日志", icon: Bell },
  { key: "system", label: "系统状态", icon: ShieldCheck },
  { key: "settings", label: "设置管理", icon: Settings }
];

const navGroups = [
  { label: "经营工作台", items: ["dashboard", "orders", "afterSales", "inventory", "finance"] },
  { label: "门店服务", items: ["reservations", "signups", "customers", "recharges"] },
  { label: "内容与增长", items: ["catalog", "content", "analytics"] },
  { label: "系统治理", items: ["audit", "notifications", "system", "settings"] }
];

const navItemMap = navItems.reduce((map, item) => {
  map[item.key] = item;
  return map;
}, {});

const collectionTabs = [
  { key: "tea_products", label: "商城商品", listTitle: "商品列表", entityLabel: "普通商品" },
  { key: "drinks", label: "堂饮茶单", listTitle: "档位下茶品", entityLabel: "茶品" },
  { key: "events", label: "活动", listTitle: "活动列表", entityLabel: "活动" }
];

const contentTabs = [
  { key: "home_carousel", label: "首页轮播" }
];

// 首页快捷入口固定 6 项，保证 3×2 规整网格（其余入口走左侧导航）
const quickActions = [
  { tab: "reservations", label: "茶室预约", icon: CalendarCheck },
  { tab: "signups", label: "活动报名", icon: TicketPercent },
  { tab: "orders", label: "订单管理", icon: ClipboardList },
  { tab: "catalog", label: "商品中心", icon: Package },
  { tab: "content", label: "运营内容", icon: PenLine },
  { tab: "customers", label: "会员管理", icon: Users }
];

const fallbackMetricIcons = [CalendarCheck, TicketPercent, BadgeDollarSign, UserPlus, CircleDollarSign];
const createPageState = () => ({ page: 1, pageSize: 20, total: 0, pageCount: 1 });
const localDateKey = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const EXPORT_PAGE_SIZE = 100;
const EXPORT_MAX_ROWS = 5000;

const pageTitles = {
  dashboard: ["经营首页", "今日概览"],
  reservations: ["茶室预约", ""],
  signups: ["活动报名", ""],
  orders: ["订单管理", "待办工作台"],
  afterSales: ["售后管理", ""],
  inventory: ["库存流水", ""],
  finance: ["财务报表", "会员信息表与微信小程序出纳日记账"],
  customers: ["会员管理", ""],
  recharges: ["充值记录", "会员储值流水（含微信支付与发货状态）"],
  catalog: ["商品中心", "普通商品、固定礼盒与自选礼盒统一管理"],
  content: ["内容管理", ""],
  analytics: ["数据统计", ""],
  audit: ["审计日志", ""],
  notifications: ["通知日志", ""],
  system: ["系统状态", ""],
  settings: ["设置管理", ""]
};

/** 仅作模块元信息兜底，页面不再展示冗长说明条 */
const moduleProfiles = {
  dashboard: { group: "经营", subject: "首页", countLabel: "项", note: "" },
  reservations: { group: "门店", subject: "预约", countLabel: "条", note: "" },
  signups: { group: "门店", subject: "报名", countLabel: "条", note: "" },
  orders: { group: "经营", subject: "订单", countLabel: "笔", note: "" },
  afterSales: { group: "经营", subject: "售后", countLabel: "笔", note: "" },
  inventory: { group: "经营", subject: "库存", countLabel: "条", note: "" },
  finance: { group: "经营", subject: "财务", countLabel: "条", note: "" },
  customers: { group: "门店", subject: "会员", countLabel: "位", note: "" },
  catalog: { group: "商品", subject: "商品", countLabel: "款", note: "" },
  content: { group: "内容", subject: "内容", countLabel: "条", note: "" },
  analytics: { group: "数据", subject: "统计", countLabel: "项", note: "" },
  audit: { group: "系统", subject: "审计", countLabel: "条", note: "" },
  notifications: { group: "系统", subject: "通知", countLabel: "条", note: "" },
  system: { group: "系统", subject: "状态", countLabel: "项", note: "" },
  settings: { group: "系统", subject: "设置", countLabel: "项", note: "" }
};

const riskPolicyByTab = {
  orders: "取消订单和售后动作需确认",
  afterSales: "退款状态需保留处理备注",
  inventory: "人工调整需填写库存原因",
  reservations: "取消预约需记录业务原因",
  signups: "取消报名需记录业务原因",
  customers: "导出/删除会员个人数据需原因",
  catalog: "商品价格、库存与上架状态变更需原因",
  content: "内容停用会影响小程序展示",
  audit: "导出审计记录需操作原因",
  notifications: "测试通知会写入投递日志",
  settings: "生产配置变更需审计"
};

const state = reactive({
  user: null,
  ready: false,
  view: "login",
  activeTab: "dashboard",
  collection: "tea_products",
  contentType: "home_carousel",
  catalogDrawerOpen: false,
  selectedCatalogIds: [],
  /** 手机端侧栏导航抽屉 */
  navOpen: false,
  /** 各模块详情/编辑抽屉：列表默认全宽，点选后再打开 */
  drawers: {
    order: false,
    afterSale: false,
    inventory: false,
    reservation: false,
    signup: false,
    customer: false,
    recharge: false,
    content: false,
    audit: false,
    notification: false
  },
  loading: "",
  loadingTab: "",
  loginError: "",
  moduleError: "",
  runtimeError: "",
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  searchOpen: false,
  searching: false,
  searchMessage: "",
  adminProfile: null,
  adminProfileError: "",
  summary: [],
  dashboard: null,
  catalogItems: [],
  /** 商品类别（product_categories），茶叶/堂饮共用 */
  productCategories: [],
  categoryManagerOpen: false,
  orders: [],
  afterSales: [],
  inventoryLogs: [],
  auditLogs: [],
  notificationLogs: [],
  systemStatus: null,
  lastLoadedAt: {},
  reservations: [],
  /** 茶室资源（预约台历行）；从 rooms 集合读取，非商品管理 */
  roomResources: [],
  /** 茶室信息（单间配置）；随设置页加载与保存，写回 rooms 集合 */
  roomForm: {
    id: "",
    name: "",
    image: "",
    thumb: "",
    capacity: "",
    floor: "",
    status: "可预定",
    visible: true
  },
  signups: [],
  customers: [],
  recharges: [],
  rechargeSummary: null,
  giftBoxPlans: [],
  giftBoxEditorOpen: false,
  customerSummary: { totalMembers: 0, totalBalance: 0, monthRecharge: 0, matchedMembers: 0 },
  contentItems: [],
  analytics: null,
  searchResults: [],
  savedViews: {},
  settings: {},
  /** 微信「发货信息管理」接入状态（getWxShippingStatus） */
  wxShippingStatus: null,
  /** 桌码列表（listTableQrs） */
  tableQrs: [],
  /** 朋友分享码（getShareQr） */
  shareQr: null,
  /** 会员储值档位（membership_plans，后台可维护） */
  rechargePlans: [],
  rechargePlanEditing: false,
  rechargePlanForm: { id: "", title: "", description: "", principalYuan: "", bonusYuan: "", sortOrder: "", enabled: true },
  rechargePlanSaving: false,
  pagination: {
    orders: createPageState(),
    afterSales: createPageState(),
    inventory: createPageState(),
    reservations: createPageState(),
    signups: createPageState(),
    customers: createPageState(),
    recharges: createPageState(),
    audit: createPageState(),
    notifications: createPageState()
  },
  selectedCatalogId: "",
  selectedOrderId: "",
  /** listOrders 返回的队列元信息（待办/库总量） */
  orderListMeta: { queue: "", bizType: "", statuses: [], todoTotal: 0, allTotal: null },
  selectedAfterSaleId: "",
  selectedAuditLogId: "",
  selectedReservationId: "",
  selectedSignupId: "",
  selectedCustomerId: "",
  selectedRechargeId: "",
  selectedContentKey: "",
  reservationCalendarDate: localDateKey(),
  reservationRangeStart: localDateKey(),
  reservationView: "board",
  reservationDrawerOpen: false
});

if (import.meta.env.DEV && typeof window !== "undefined") {
  window.__SANMUHE_ADMIN_STATE__ = state;
}

const filters = reactive({
  global: "",
  catalog: "",
  catalogShelf: "",
  catalogCategory: "",
  catalogFlag: "",
  catalogProductType: "",
  orderBizType: "",
  /** todo=店员待办队列（默认）；all=可查全部/单状态 */
  orderQueue: "todo",
  orderStatus: "",
  orderKeyword: "",
  afterSaleStatus: "",
  afterSaleKeyword: "",
  inventoryKeyword: "",
  reservationStatus: "",
  reservationKeyword: "",
  signupStatus: "",
  signupKeyword: "",
  customerKeyword: "",
  rechargeStatus: "",
  rechargeKeyword: "",
  auditKeyword: "",
  notificationKeyword: ""
});

/** 订单业务线：与云函数 bizType 对齐（统一池 + 业务线视图） */
const ORDER_BIZ_OPTIONS = [
  { value: "", label: "全部业务" },
  { value: "dinein", label: "堂饮点单" },
  { value: "retail", label: "茶叶商城" }
];

/** 视图：待办工作台 vs 全部 */
const ORDER_QUEUE_OPTIONS = [
  { value: "todo", label: "待办" },
  { value: "all", label: "全部" }
];

/** 各业务线默认待办状态（与 manageOperations.todoStatusesForBiz 对齐；堂饮在线付即完成，不进待办） */
function todoStatusesForBiz(bizType = "") {
  if (bizType === "dinein") return ["待确认", "制作中"];
  if (bizType === "retail") return ["待发货", "待自提"];
  return ["待支付", "待确认", "制作中", "待发货", "待自提"];
}

function orderQueueHint() {
  const meta = state.orderListMeta || {};
  const listTotal = Number(state.pagination.orders?.total || state.orders.length || 0);
  if (filters.orderQueue !== "todo") {
    const statusPart = filters.orderStatus ? `状态：${filters.orderStatus}` : "全部状态";
    return `${statusPart} · 当前 ${listTotal} 笔`;
  }
  const biz = ORDER_BIZ_OPTIONS.find((item) => item.value === filters.orderBizType)?.label || "全部业务";
  const statuses = todoStatusesForBiz(filters.orderBizType).join(" / ");
  const allTotal = meta.allTotal != null ? Number(meta.allTotal) : null;
  if (allTotal != null && allTotal > listTotal) {
    return `待办 · ${biz} · ${statuses} · 待办 ${listTotal} 笔 / 库中 ${allTotal} 笔（历史在「全部」）`;
  }
  return `待办 · ${biz} · ${statuses} · ${listTotal} 笔`;
}

const loginForm = reactive({ username: "", password: "" });

const emptyGiftBoxForm = () => ({
  id: "",
  name: "",
  description: "",
  image: "",
  category: "礼盒",
  priceMode: "per_brew",
  boxFeeYuan: "18",
  boxCostYuan: "0",
  selectionMode: "double",
  minTypes: 2,
  maxTypes: 2,
  brewsPerType: 6,
  allowDuplicate: true,
  note: "",
  stock: 100,
  visible: true,
  sort: 10,
  pool: []
});

const giftBoxForm = reactive(emptyGiftBoxForm());

async function fetchGiftBoxPlans() {
  const result = await callFunction("manageOperations", { action: "listGiftBoxPlans" });
  state.giftBoxPlans = result.plans || [];
}

async function loadGiftBoxPlans() {
  await withLoading("读取礼盒", fetchGiftBoxPlans);
}

function openGiftBoxEditor(plan) {
  state.catalogDrawerOpen = false;
  if (plan) {
    const selection = plan.selection || {};
    Object.assign(giftBoxForm, {
      id: plan.id || "",
      name: plan.name || "",
      description: plan.description || "",
      image: plan.image || (plan.images && plan.images[0]) || "",
      category: plan.category || "礼盒",
      priceMode: plan.priceMode || "per_brew",
      boxFeeYuan: plan.boxFeeFen ? String(plan.boxFeeFen / 100) : "0",
      boxCostYuan: plan.boxCostFen !== undefined && plan.boxCostFen !== null ? String(plan.boxCostFen / 100) : "0",
      selectionMode: selection.mode || "double",
      minTypes: Number(selection.minTypes) || (selection.mode === "double" ? 2 : 1),
      maxTypes: Number(selection.maxTypes) || (selection.mode === "double" ? 2 : 1),
      brewsPerType: Number(selection.brewsPerType) || 6,
      allowDuplicate: selection.allowDuplicate === true,
      note: selection.note || "",
      stock: Number(plan.stock) || 0,
      visible: plan.visible !== false,
      sort: Number(plan.sort) || 10,
      pool: (plan.pool || []).map((t) => ({
        teaId: t.teaId || "",
        name: t.name || "",
        priceYuan: t.priceFen ? String(t.priceFen / 100) : "",
        teaCostYuan: t.teaCostFen !== undefined && t.teaCostFen !== null ? String(t.teaCostFen / 100) : "0"
      }))
    });
  } else {
    Object.assign(giftBoxForm, emptyGiftBoxForm());
  }
  state.giftBoxEditorOpen = true;
}

function closeGiftBoxEditor() {
  state.giftBoxEditorOpen = false;
}

function addGiftPoolRow() {
  giftBoxForm.pool.push({ teaId: "", name: "", priceYuan: "", teaCostYuan: "0" });
}

function removeGiftPoolRow(index) {
  giftBoxForm.pool.splice(index, 1);
}

function giftBoxSelectionLabel(plan) {
  const s = plan.selection || {};
  if (s.mode === "double") {
    return `选 ${s.minTypes || 2} 款 × 各 ${s.brewsPerType || 6} 泡`;
  }
  return `选 1 款 × ${s.brewsPerType || 6} 泡`;
}

function giftBoxPriceModeLabel(plan) {
  return plan.priceMode === "whole_box" ? "整盒价" : `按泡计价${plan.boxFeeFen ? ` +包装¥${(plan.boxFeeFen / 100).toFixed(0)}` : ""}`;
}

async function saveGiftBoxPlanForm() {
  const name = giftBoxForm.name.trim();
  if (!name) {
    showToast("请填写礼盒名称");
    return;
  }
  const boxCostRaw = giftBoxForm.boxCostYuan;
  const boxCostNum = Number(boxCostRaw);
  if (boxCostRaw === "" || boxCostRaw === null || boxCostRaw === undefined || !Number.isFinite(boxCostNum) || boxCostNum < 0) {
    showToast("请填写礼盒包材成本（无成本请填 0）");
    return;
  }
  const generatedTeaIdPrefix = `gift-tea-${Date.now().toString(36)}`;
  for (const t of giftBoxForm.pool) {
    const teaCostNum = Number(t.teaCostYuan);
    if (t.teaCostYuan === "" || t.teaCostYuan === null || t.teaCostYuan === undefined || !Number.isFinite(teaCostNum) || teaCostNum < 0) {
      showToast(`请填写茶池「${String(t.name || "未命名").trim()}」成本（无成本请填 0）`);
      return;
    }
  }
  const pool = giftBoxForm.pool.map((t, index) => ({
    teaId: String(t.teaId || `${generatedTeaIdPrefix}-${index + 1}`).trim(),
    name: String(t.name || "").trim(),
    priceFen: Math.round((Number(t.priceYuan) || 0) * 100),
    teaCostFen: Math.max(0, Math.round((Number(t.teaCostYuan) || 0) * 100))
  }));
  if (!pool.length || pool.some((t) => !t.name || t.priceFen <= 0)) {
    showToast("茶池至少一款，且每款需有名称与价格");
    return;
  }
  await withLoading("保存礼盒", async () => {
    await callFunction("manageOperations", {
      action: "saveGiftBoxPlan",
      data: {
        id: giftBoxForm.id,
        name,
        description: giftBoxForm.description,
        images: [giftBoxForm.image].filter(Boolean),
        image: giftBoxForm.image,
        category: giftBoxForm.category || "礼盒",
        priceMode: giftBoxForm.priceMode,
        boxFeeFen: Math.round((Number(giftBoxForm.boxFeeYuan) || 0) * 100),
        boxCostFen: Math.max(0, Math.round(boxCostNum * 100)),
        selection: {
          mode: giftBoxForm.selectionMode,
          minTypes: Math.max(1, Number(giftBoxForm.minTypes) || 1),
          maxTypes: Math.max(1, Number(giftBoxForm.maxTypes) || 1),
          brewsPerType: Math.max(1, Number(giftBoxForm.brewsPerType) || 1),
          allowDuplicate: giftBoxForm.allowDuplicate,
          note: giftBoxForm.note
        },
        stock: Math.max(0, Number(giftBoxForm.stock) || 0),
        visible: giftBoxForm.visible,
        sort: Math.max(0, Number(giftBoxForm.sort) || 0),
        pool
      }
    });
    showToast("礼盒已保存");
    state.giftBoxEditorOpen = false;
    await loadGiftBoxPlans();
  });
}

async function removeGiftBoxPlanItem(plan) {
  const reason = await promptActionReason(`删除礼盒「${plan.name}」`);
  if (!reason) {
    return;
  }
  await withLoading("删除礼盒", async () => {
    await callFunction("manageOperations", {
      action: "removeGiftBoxPlan",
      id: plan.id,
      reason
    });
    showToast("礼盒已删除");
    await loadGiftBoxPlans();
  });
}
const uploadState = reactive({ catalog: "", content: "", category: "", room: "" });
const orderForm = reactive({
  trackingCompany: "SF",
  trackingNo: "",
  cancelReason: ""
});
/** 微信运力编码（标记发货用） */
const EXPRESS_COMPANY_OPTIONS = [
  { code: "SF", label: "顺丰速运" },
  { code: "STO", label: "申通快递" },
  { code: "YTO", label: "圆通速递" },
  { code: "ZTO", label: "中通快递" },
  { code: "YD", label: "韵达速递" },
  { code: "JTSD", label: "极兔速递" },
  { code: "JD", label: "京东物流" },
  { code: "EMS", label: "邮政 EMS" },
  { code: "DBL", label: "德邦快递" },
  { code: "HTKY", label: "百世快递" }
];
/** 企微快捷录单号（手机端直达 ?quickShip=<orderNo>） */
const quickShip = reactive({
  open: false,
  pendingOrderNo: "",
  orderNo: "",
  loading: false,
  submitting: false,
  error: "",
  notice: "",
  order: null,
  trackingCompany: "SF",
  trackingNo: ""
});

function readQuickShipParam() {
  try {
    return String(new URLSearchParams(window.location.search).get("quickShip") || "").trim().slice(0, 64);
  } catch (error) {
    return "";
  }
}

function clearQuickShipParam() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("quickShip")) {
      url.searchParams.delete("quickShip");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
  } catch (error) {
    // ignore
  }
}

function guessExpressCompany(rawTrackingNo) {
  const code = String(rawTrackingNo || "").replace(/\s+/g, "").toUpperCase();
  if (!code) return "";
  if (/^SF\d+/.test(code)) return "SF";
  if (/^JT\d+/.test(code)) return "JTSD";
  if (/^YT\d+/.test(code)) return "YTO";
  if (/^JD[A-Z0-9]+/.test(code)) return "JD";
  if (/^DPK\d+/.test(code)) return "DBL";
  if (/^77\d{11,}$/.test(code)) return "STO";
  if (/^(73|75|78)\d{11,}$/.test(code)) return "ZTO";
  if (/^(43|46)\d{11,}$/.test(code)) return "YD";
  if (/^(10|11|12|97|98)\d{11}$/.test(code)) return "EMS";
  return "";
}

function onQuickShipTrackingInput() {
  const cleaned = String(quickShip.trackingNo || "").replace(/\s+/g, "");
  if (cleaned !== quickShip.trackingNo) {
    quickShip.trackingNo = cleaned;
  }
  const guessed = guessExpressCompany(cleaned);
  if (guessed) {
    quickShip.trackingCompany = guessed;
  }
}

async function fetchQuickShipOrder(orderNo) {
  const result = await callFunction("manageOperations", {
    action: "listOrders",
    keyword: orderNo,
    queue: "all",
    page: 1,
    pageSize: 10
  });
  const list = Array.isArray(result && result.orders) ? result.orders : [];
  return list.find((item) => item && item.orderNo === orderNo) || list[0] || null;
}

async function openQuickShipModal(orderNo) {
  const target = String(orderNo || "").trim();
  if (!target) return;
  quickShip.open = true;
  quickShip.orderNo = target;
  quickShip.pendingOrderNo = "";
  quickShip.loading = true;
  quickShip.error = "";
  quickShip.notice = "";
  quickShip.order = null;
  try {
    const order = await fetchQuickShipOrder(target);
    if (!order) {
      quickShip.error = `未找到订单 ${target}，请确认订单号或进入后台查看。`;
      return;
    }
    quickShip.order = order;
    quickShip.trackingCompany = order.trackingCompanyCode || order.trackingCompany || "SF";
    quickShip.trackingNo = order.trackingNo || "";
  } catch (error) {
    quickShip.error = (error && error.message) || "读取订单失败，请重试";
  } finally {
    quickShip.loading = false;
  }
}

async function submitQuickShip() {
  const order = quickShip.order;
  if (!order || quickShip.submitting) return;
  const trackingNo = String(quickShip.trackingNo || "").replace(/\s+/g, "");
  const trackingCompany = String(quickShip.trackingCompany || "").trim();
  if (!trackingCompany) {
    quickShip.error = "请选择快递公司";
    return;
  }
  if (!trackingNo) {
    quickShip.error = "请填写快递单号";
    return;
  }
  quickShip.submitting = true;
  quickShip.error = "";
  quickShip.notice = "";
  try {
    const shipResult = await callFunction("manageOperations", {
      action: "markShipped",
      orderId: order._id,
      orderNo: order.orderNo,
      trackingCompany,
      trackingNo
    });
    const refreshed = await fetchQuickShipOrder(order.orderNo);
    if (refreshed) quickShip.order = refreshed;
    const wxOk = Boolean(shipResult && shipResult.wxShipping && shipResult.wxShipping.ok);
    const wxMsg = shipResult && shipResult.wxShipping && shipResult.wxShipping.message;
    quickShip.notice = wxOk
      ? (wxMsg || "已标记发货并同步微信，订单已进入结算周期。")
      : (wxMsg || "订单已标记发货，但微信同步未成功，请点下方重试。");
    showToast(wxOk ? "已发货并同步微信" : "已发货，微信同步待重试");
    if (state.activeTab === "orders") await loadOrders();
    await refreshSummary();
  } catch (error) {
    quickShip.error = (error && error.message) || "标记发货失败，请重试";
  } finally {
    quickShip.submitting = false;
  }
}

async function retryQuickShipWx() {
  const order = quickShip.order;
  if (!order || quickShip.submitting) return;
  quickShip.submitting = true;
  quickShip.error = "";
  quickShip.notice = "";
  try {
    const retryResult = await callFunction("manageOperations", {
      action: "retryWxShipping",
      orderId: order._id,
      orderNo: order.orderNo
    });
    const refreshed = await fetchQuickShipOrder(order.orderNo);
    if (refreshed) quickShip.order = refreshed;
    quickShip.notice = (retryResult && retryResult.message) || "微信发货同步已完成";
    showToast(quickShip.notice);
  } catch (error) {
    quickShip.error = (error && error.message) || "微信发货同步失败，请稍后重试";
  } finally {
    quickShip.submitting = false;
  }
}

async function closeQuickShipModal(goToOrder = false) {
  const targetOrderNo = quickShip.orderNo;
  quickShip.open = false;
  quickShip.error = "";
  quickShip.notice = "";
  clearQuickShipParam();
  if (goToOrder && targetOrderNo && canAccessTab("orders")) {
    state.activeTab = "orders";
    filters.orderQueue = "all";
    filters.orderKeyword = targetOrderNo;
    await loadOrders();
  }
}
const afterSaleForm = reactive({
  status: "审核中",
  refundAmount: 0,
  reason: "",
  note: "",
  skipAutoRefund: false
});
const inventoryForm = reactive({
  collection: "tea_products",
  id: "",
  delta: 0,
  note: ""
});
/** 调库抽屉：按类型加载的商品列表 */
const inventoryProductOptions = ref([]);
/** 分类下拉当前选项（含 SELECT_CUSTOM_VALUE） */
const catalogCategoryChoice = ref("");
/** 活动日期：HTML date 绑定（YYYY-MM-DD），保存时格式化为前台展示文案 */
const catalogDateIso = ref("");
/** 类别管理：新建/编辑表单（堂饮类别=档位，含价格/单位） */
const categoryForm = reactive({
  id: "",
  name: "",
  sort: 10,
  channel: "tea_products",
  visible: true,
  price: 0,
  unit: "道",
  badge: "",
  serviceType: "tasting",
  tagline: "",
  brewStyle: "热泡茶",
  color: "",
  image: ""
});
/** 内容链接目标：页面预设或自定义 */
const noticeTestForm = reactive({
  kind: "reservationStatus",
  openid: "",
  note: "后台测试发送"
});
const toast = reactive({ show: false, text: "" });
const actionDialog = reactive({
  open: false,
  mode: "confirm",
  title: "",
  message: "",
  expected: "",
  input: "",
  reason: "",
  productSummary: "",
  teaCostYuan: "",
  boxCostYuan: "",
  choice: "",
  choices: [],
  amount: "",
  amountLabel: "退款金额（元）",
  direction: "debit",
  showAmountWhen: "",
  maxAmount: 0,
  inputLabel: "",
  confirmText: "确认",
  cancelText: "取消",
  danger: false,
  error: ""
});
const orderBroadcast = reactive({
  enabled: false,
  starting: false,
  polling: false,
  visible: typeof document === "undefined" ? true : !document.hidden,
  wakeLockSupported: typeof navigator !== "undefined" && "wakeLock" in navigator,
  wakeLockActive: false,
  wakeMessage: "",
  speechSupported: typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window,
  lastCheckedAt: "",
  lastAlertAt: "",
  lastOrderNo: "",
  error: "",
  audioMessage: "",
  queueCount: 0
});
let toastTimer = null;
let actionDialogResolve = null;
let cleanupRuntimeGuards = null;
let cleanupOrderBroadcastRuntime = null;
let orderBroadcastTimer = null;
let wakeLockSentinel = null;
let broadcastAudioContext = null;
let broadcastVoices = [];
let speechQueue = [];
let speechActive = false;
let speechTimer = null;
let speechRunId = 0;
let broadcastSessionId = 0;
const seenOrderAlertKeys = new Set();
const globalSearchInput = ref(null);

const emptyCatalogSpec = () => ({
  label: "",
  weight: "",
  price: 0,
  teaCostYuan: 0,
  boxCostYuan: 0,
  stock: 0
});

const emptyCatalog = () => ({
  id: "",
  name: "",
  title: "",
  category: "",
  /** simple | fixed_giftbox；自选礼盒单独来自 gift_box_plans */
  productType: "simple",
  price: 0,
  teaCostYuan: 0,
  boxCostYuan: 0,
  unit: "",
  stock: 0,
  capacity: "",
  floor: "",
  date: "",
  time: "",
  place: "",
  quota: 30,
  signed: 0,
  status: "上架",
  /** 表单用：on | off | draft，保存时映射 visible/status */
  shelfStatus: "on",
  image: "",
  thumb: "",
  /** 多图：数组，第一张即主图（image/thumb 与其同步） */
  images: [],
  notes: "",
  taste: "",
  summary: "",
  detail: "",
  origin: "",
  year: "",
  roast: "",
  sort: 10,
  visible: true,
  deleted: false,
  specs: [],
  /** 堂饮茶品：所属档位 id（drink-001） */
  categoryId: "",
  /** 档位内分组（知味下的岩茶/红茶…） */
  groupName: "",
  subtitle: "",
  /** 兼容旧数据；新堂饮不再用 teaGroups 文本 */
  teaGroups: [],
  tagline: "",
  brewStyle: "热泡茶",
  serviceType: "tasting",
  notes: ""
});

/** 零售茶叶才用 specs 计价；堂饮是「档位 + 可选茶」 */
function isTeaProductsCollection(collection = state.collection) {
  return collection === "tea_products";
}

function isDrinksCollection(collection = state.collection) {
  return collection === "drinks";
}

/** 茶叶/堂饮支持上架状态枚举 */
function supportsProductShelf(collection = state.collection) {
  return isTeaProductsCollection(collection) || isDrinksCollection(collection);
}

const CATALOG_SHELF_OPTIONS = [
  { value: "on", label: "上架" },
  { value: "off", label: "下架" },
  { value: "draft", label: "草稿" }
];

const CATALOG_FLAG_OPTIONS = [
  { value: "", label: "全部标记" },
  { value: "low_stock", label: "低库存" },
  { value: "no_image", label: "缺图片" }
];

const CATALOG_PRODUCT_TYPE_OPTIONS = [
  { value: "", label: "全部类型" },
  { value: "simple", label: "普通商品" },
  { value: "fixed_giftbox", label: "固定礼盒" },
  { value: "configurable_giftbox", label: "自选礼盒" }
];

function isGiftBoxCatalogRow(item) {
  return item?.__catalogSource === "giftbox";
}

function catalogProductType(item) {
  if (isGiftBoxCatalogRow(item)) return "configurable_giftbox";
  if (item?.productType === "fixed_giftbox") return "fixed_giftbox";
  if (item?.productType === "simple") return "simple";
  // 兼容旧数据：历史上没有 productType，礼盒仅通过 category 标记。
  return String(item?.category || "").trim() === "礼盒" ? "fixed_giftbox" : "simple";
}

function catalogProductTypeLabel(item) {
  return CATALOG_PRODUCT_TYPE_OPTIONS.find((option) => option.value === catalogProductType(item))?.label || "普通商品";
}

function catalogRowKey(item) {
  return `${isGiftBoxCatalogRow(item) ? "giftbox" : "product"}:${item?.id || item?._id || "unknown"}`;
}

/** 下拉中的「自定义」哨兵值，不落库 */
const SELECT_CUSTOM_VALUE = "__custom__";

/** 无云端类别时的兜底预设（与 seed product_categories 对齐） */
const TEA_CATEGORY_PRESETS = ["红茶", "白茶", "岩茶", "普洱茶", "单丛"];
/** 堂饮分类=点单左侧档位 */
const DRINK_CATEGORY_PRESETS = ["初见", "知味", "臻藏", "烹茶暖叙", "芳茗润茶"];
/** 活动 Tab：与 pages/events 固定分类对齐 */
const EVENT_CATEGORY_PRESETS = ["养心茶会", "学茶", "时令茶会"];
/** 活动状态：与前台 utils/eventStatus 一致；默认敬请期待 */
const EVENT_STATUS_OPTIONS = ["敬请期待", "报名中", "已满", "已结束", "已取消"];

const CONTENT_TYPE_OPTIONS = [
  { value: "home_carousel", label: "首页轮播" }
];

const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

const forms = reactive({
  catalog: emptyCatalog(),
  content: {
    key: "",
    type: "home_carousel",
    title: "",
    subtitle: "",
    summary: "",
    image: "",
    sort: 10,
    visible: true
  }
});

const currentTitle = computed(() => pageTitles[state.activeTab] || pageTitles.dashboard);
const currentModuleProfile = computed(() => moduleProfiles[state.activeTab] || moduleProfiles.dashboard);
const currentUser = computed(() => {
  const user = state.user;
  if (!user || typeof user !== "object") return "禾煦管理员";
  const meta = user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
  return user.username
    || user.name
    || user.email
    || user.nickName
    || user.nickname
    || meta.username
    || meta.nickName
    || meta.name
    || user.uid
    || user.id
    || meta.uid
    || "禾煦管理员";
});
const currentRoleName = computed(() => state.adminProfileError ? "未授权" : "管理员");
const orderBroadcastStatusTone = computed(() => {
  if (orderBroadcast.error || orderBroadcast.audioMessage) return "danger";
  if (orderBroadcast.starting || (orderBroadcast.enabled && !orderBroadcast.visible)) return "warn";
  return orderBroadcast.enabled ? "good" : "neutral";
});
const orderBroadcastStatusLabel = computed(() => {
  if (orderBroadcast.starting) return "正在连接";
  if (orderBroadcast.audioMessage) return "声音异常，请点测试";
  if (orderBroadcast.error) return "检查异常，自动重试中";
  if (!orderBroadcast.enabled) return "未开启";
  if (!orderBroadcast.visible) return "等待回到前台";
  return "运行中";
});
const orderBroadcastStatusDetail = computed(() => {
  if (orderBroadcast.starting) return "正在建立最新已付款订单基线，不会补播开启前的旧订单。";
  if (orderBroadcast.audioMessage) return orderBroadcast.audioMessage;
  if (orderBroadcast.error) return `最近检查失败：${orderBroadcast.error}`;
  if (!orderBroadcast.enabled) return "连接普通蓝牙音箱后点击开启。语音：新订单 / 订单已支付 / 会员充值。";
  if (!orderBroadcast.visible) return "页面进入后台后浏览器可能暂停检查；回到本页会立即补查。";
  if (orderBroadcast.wakeMessage) return orderBroadcast.wakeMessage;
  return orderBroadcast.wakeLockActive
    ? "每 5 秒检查一次新订单，屏幕常亮已保持。"
    : "每 5 秒检查一次新订单，请保持本页在前台并关闭系统自动锁屏。";
});
const orderBroadcastLastCheck = computed(() => orderBroadcast.lastCheckedAt ? formatDate(orderBroadcast.lastCheckedAt) : "尚未检查");
const headerSignalCount = computed(() => {
  const summary = state.systemStatus?.summary || {};
  return Number(summary.warn || 0) + Number(summary.error || 0);
});
const selectedOrder = computed(() => state.orders.find((item) => item._id === state.selectedOrderId) || null);
const selectedAfterSale = computed(() => state.afterSales.find((item) => item._id === state.selectedAfterSaleId) || null);
const selectedAuditLog = computed(() => state.auditLogs.find((item) => item._id === state.selectedAuditLogId) || null);
const selectedReservation = computed(() => state.reservations.find((item) => item._id === state.selectedReservationId) || null);
const selectedSignup = computed(() => state.signups.find((item) => item._id === state.selectedSignupId) || null);
const selectedCustomer = computed(() => state.customers.find((item) => item.id === state.selectedCustomerId) || null);
const selectedRecharge = computed(() => state.recharges.find((item) => item._id === state.selectedRechargeId) || null);
const selectedCustomerSignal = computed(() => customerSignal(selectedCustomer.value));

function openDrawer(key) {
  if (key in state.drawers) state.drawers[key] = true;
}

function closeDrawer(key) {
  if (key in state.drawers) state.drawers[key] = false;
}

function selectOrder(order) {
  state.selectedOrderId = order?._id || "";
  openDrawer("order");
}

function selectAfterSale(order) {
  state.selectedAfterSaleId = order?._id || "";
  if (order) fillAfterSaleForm(order);
  openDrawer("afterSale");
}

function selectReservation(record) {
  state.selectedReservationId = record?._id || "";
  state.reservationDrawerOpen = !!record;
}

function closeReservationDrawer() {
  state.reservationDrawerOpen = false;
}

function selectSignup(record) {
  state.selectedSignupId = record?._id || "";
  openDrawer("signup");
}

function selectCustomer(customer) {
  state.selectedCustomerId = customer?.id || "";
  openDrawer("customer");
}

function selectRecharge(row) {
  state.selectedRechargeId = row?._id || "";
  openDrawer("recharge");
}

function rechargeMemberLabel(row) {
  const name = String(row?.memberName || "").trim();
  const phone = maskPhone(row?.memberPhone || "");
  if (name && phone) return `${name}（${phone}）`;
  if (name) return name;
  if (phone) return phone;
  if (row?.memberCardNo) return row.memberCardNo;
  return maskOpenid(row?._openid) || "访客";
}

function orderPayModeLabel(order = {}) {
  const mode = String(order.payMode || "").toLowerCase();
  if (mode === "wechat") return "微信支付";
  if (mode === "balance") return "会员余额";
  if (mode === "manual") return "线下/免支付";
  if (order.transactionId) return "微信支付";
  return "未指定";
}

function orderPayStatusLabel(order = {}) {
  const ps = String(order.payStatus || "").toLowerCase();
  const map = {
    paid: "已支付",
    partial_refunded: "部分退款",
    refunded: "已退款",
    refunding: "退款中",
    refunding_pending: "退款处理中",
    paid_retained: "已支付（不退）",
    pending: "待支付",
    manual: "免支付·待确认",
    expired: "已超时",
    failed: "支付失败",
    cancelled: "已取消"
  };
  return map[ps] || order.payStatus || "-";
}

function formatOrderItemsCsv(order = {}) {
  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length) return "";
  return items.map((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unit = item.options && item.options.unit ? `(${item.options.unit})` : "";
    return `${item.name || "商品"}${unit}x${qty}`;
  }).join("；");
}

function rechargeAmountYuan(row) {
  const fen = Number(row?.payAmountFen ?? row?.principalFen ?? 0) || 0;
  return fen / 100;
}

function selectAuditLog(log) {
  state.selectedAuditLogId = log?._id || "";
  openDrawer("audit");
}
const visibleNavGroups = computed(() => navGroups
  .map((group) => ({
    ...group,
    items: group.items.map((key) => navItemMap[key]).filter((item) => item && canAccessTab(item.key))
  }))
  .filter((group) => group.items.length));
const visibleQuickActions = computed(() => quickActions.filter((action) => canAccessTab(action.tab)));
const activeCollectionTab = computed(() => {
  return collectionTabs.find((item) => item.key === state.collection) || collectionTabs[0];
});
const catalogListTitle = computed(() => activeCollectionTab.value?.listTitle || "资料列表");
const catalogEntityLabel = computed(() => {
  if (isTeaProductsCollection() && forms.catalog.productType === "fixed_giftbox") return "固定礼盒";
  return activeCollectionTab.value?.entityLabel || "资料";
});
const accessBlocked = computed(() => !!state.adminProfileError);
const accessBlockTitle = computed(() => "无法验证管理员身份");
const accessBlockHint = computed(() => `${state.adminProfileError || "管理员身份验证失败"}。后台不会继续读取经营数据，请退出后重新登录或检查管理员白名单。`);
function parseTimeToMinutes(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatMinutesToTime(total) {
  const safe = Math.max(0, Number(total) || 0);
  const hour = Math.floor(safe / 60);
  const minute = safe % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** 台历时刻列表：读设置里的可约时段与步长 */
const reservationBoardSlotTimes = computed(() => {
  const settings = state.settings || {};
  const open = parseTimeToMinutes(settings.bookingOpenTime || "10:00");
  const close = parseTimeToMinutes(settings.bookingCloseTime || "21:30");
  const step = Math.max(15, Math.min(60, Number(settings.bookingSlotStepMinutes) || 30));
  if (!Number.isFinite(open) || !Number.isFinite(close) || close <= open) {
    return ["10:00", "12:30", "15:00", "17:30", "20:00"];
  }
  const times = [];
  for (let m = open; m < close; m += step) {
    times.push(formatMinutesToTime(m));
  }
  return times.length ? times : ["10:00"];
});

const reservationBoardColumnStyle = computed(() => {
  const n = Math.max(1, reservationBoardSlotTimes.value.length);
  return {
    gridTemplateColumns: `118px repeat(${n}, minmax(58px, 1fr))`
  };
});

function reservationTimeRange(item = {}) {
  const start = parseTimeToMinutes(item.time || item.slot);
  let end = parseTimeToMinutes(item.endTime);
  if (!Number.isFinite(end) && Number.isFinite(start)) {
    const dur = Number(item.durationMinutes)
      || Number(state.settings?.bookingMinDurationMinutes)
      || 120;
    end = start + Math.max(30, dur);
  }
  return { start, end };
}

function reservationSlotLabel(item = {}) {
  const start = String(item.time || item.slot || "").trim();
  const end = String(item.endTime || "").trim();
  if (start && end) return `${start}–${end}`;
  return start || end || "—";
}

function reservationPayLabel(item = {}) {
  const pay = String(item.payStatus || "").trim();
  const map = {
    paid: "已支付",
    pending: "待支付",
    refunding: "退款中",
    refunded: "已退款",
    partial_refunded: "部分退款",
    cancelled: "已取消支付"
  };
  if (map[pay]) return map[pay];
  if (pay) return pay;
  if (/待支付/.test(item.status || "")) return "待支付";
  if (/已确认|已完成/.test(item.status || "")) return "已支付";
  return "—";
}

/** 当日台历：按茶室分行，按 time–endTime 与格子区间重叠标占用 */
const reservationCalendarRows = computed(() => {
  const day = state.reservationCalendarDate;
  const slotTimes = reservationBoardSlotTimes.value;
  const step = Math.max(15, Math.min(60, Number(state.settings?.bookingSlotStepMinutes) || 30));
  const slotMins = slotTimes.map(parseTimeToMinutes);

  const rows = {};
  const ensureRow = (key, roomId = "") => {
    if (!rows[key]) {
      rows[key] = {
        room: key,
        roomId: roomId || "",
        slots: slotTimes.map((time, index) => ({
          time,
          startMins: slotMins[index],
          endMins: slotMins[index] + step,
          busy: false,
          record: null,
          records: []
        }))
      };
    }
    return rows[key];
  };

  (state.roomResources || []).forEach((room) => {
    if (!room || room.removed === true) return;
    if (room.visible === false) return;
    const name = String(room.name || room.title || room.id || "茶室").trim();
    ensureRow(name, room.id);
  });

  (state.reservations || [])
    .filter((item) => (item.day || item.date || "").slice(0, 10) === day && !/已取消/.test(item.status || ""))
    .forEach((item) => {
      const roomKey = String(item.roomName || item.room || "未分配茶室").trim() || "未分配茶室";
      const row = ensureRow(roomKey, item.roomId || "");
      const { start, end } = reservationTimeRange(item);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
      row.slots.forEach((slot) => {
        if (start < slot.endMins && end > slot.startMins) {
          slot.busy = true;
          slot.records.push(item);
          if (!slot.record) slot.record = item;
        }
      });
    });

  return Object.values(rows);
});

/** 当日列表（与台历同日） */
const reservationsForCalendarDay = computed(() => {
  const day = state.reservationCalendarDate;
  return (state.reservations || []).filter((item) => (item.day || item.date || "").slice(0, 10) === day);
});

/** 排期区间：从选择的起始日连续展示 7 天。 */
const reservationWeekDays = computed(() => {
  const start = state.reservationRangeStart;
  return Array.from({ length: 7 }, (_, i) => addDaysToDateStr(start, i));
});

/** 排期范围显示文案：2026-08-14 ~ 08-20 */
const reservationRangeLabel = computed(() => {
  const days = reservationWeekDays.value;
  if (!days.length) return state.reservationRangeStart;
  const end = days[days.length - 1];
  return `${days[0]} ~ ${end.slice(5)}`;
});

const canShiftReservationBackward = computed(() => state.reservationRangeStart > localDateKey());

/** 当前 7 天全部预约（未取消优先，取消的仍保留供查看） */
const reservationsForRange = computed(() => {
  const start = state.reservationRangeStart;
  const end = addDaysToDateStr(start, 6);
  return (state.reservations || []).filter((item) => {
    const d = (item.day || item.date || "").slice(0, 10);
    return d >= start && d <= end;
  });
});

/** 周视图：时段行 × 日期列，格子标记占用 */
const reservationWeekTable = computed(() => {
  const slotTimes = reservationBoardSlotTimes.value;
  const slotMins = slotTimes.map(parseTimeToMinutes);
  const step = Math.max(15, Math.min(60, Number(state.settings?.bookingSlotStepMinutes) || 30));
  const rows = [];
  const dayItems = {};
  reservationWeekDays.value.forEach((day) => { dayItems[day] = []; });
  reservationsForRange.value.forEach((item) => {
    const d = (item.day || item.date || "").slice(0, 10);
    if (dayItems[d]) dayItems[d].push(item);
  });
  slotTimes.forEach((time, index) => {
    const cells = reservationWeekDays.value.map((day) => {
      const records = dayItems[day].filter((item) => !/已取消/.test(item.status || ""));
      const slotStart = slotMins[index];
      const slotEnd = slotStart + step;
      // 预约时间范围与当前时段有重叠时，整段都显示为占用。
      const hit = records.find((item) => {
        const { start, end } = reservationTimeRange(item);
        return Number.isFinite(start)
          && Number.isFinite(end)
          && start < slotEnd
          && end > slotStart;
      });
      // 不回退到当天首条预约，避免空闲时段被误标为已确认。
      return { day, time, records, record: hit || null };
    });
    rows.push({ time, cells });
  });
  return rows;
});

const reservationDayStats = computed(() => {
  const rows = reservationsForCalendarDay.value;
  const count = (re) => rows.filter((item) => re.test(String(item.status || ""))).length;
  return {
    total: rows.length,
    pendingPay: count(/待支付/),
    confirmed: count(/已确认/),
    completed: count(/已完成/),
    noshow: count(/未到店/),
    cancelled: count(/已取消/),
    abnormal: count(/异常/)
  };
});

/** 资源台历：横跨事件条（非格子墙） */
const reservationTimelineModel = computed(() => {
  const open = parseTimeToMinutes(state.settings?.bookingOpenTime || "10:00");
  const close = parseTimeToMinutes(state.settings?.bookingCloseTime || "21:30");
  const openSafe = Number.isFinite(open) ? open : 10 * 60;
  const closeSafe = Number.isFinite(close) && close > openSafe ? close : openSafe + 11 * 60 + 30;
  const span = Math.max(60, closeSafe - openSafe);
  const hourMarks = [];
  for (let m = openSafe; m <= closeSafe; m += 60) {
    hourMarks.push({
      time: formatMinutesToTime(m),
      leftPct: ((m - openSafe) / span) * 100
    });
  }

  const day = state.reservationCalendarDate;
  const dayItems = (state.reservations || []).filter(
    (item) => (item.day || item.date || "").slice(0, 10) === day && !/已取消/.test(item.status || "")
  );

  const rowMap = {};
  const ensure = (name, roomId = "") => {
    const key = name || "茶室";
    if (!rowMap[key]) rowMap[key] = { room: key, roomId, events: [] };
    return rowMap[key];
  };

  (state.roomResources || []).forEach((room) => {
    if (!room || room.removed === true || room.visible === false) return;
    ensure(String(room.name || room.title || room.id || "茶室").trim(), room.id);
  });

  dayItems.forEach((item) => {
    const roomName = String(item.roomName || item.room || "未分配茶室").trim() || "未分配茶室";
    const row = ensure(roomName, item.roomId || "");
    const { start, end } = reservationTimeRange(item);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    const left = ((Math.max(start, openSafe) - openSafe) / span) * 100;
    const right = ((Math.min(end, closeSafe) - openSafe) / span) * 100;
    const width = Math.max(2.5, right - left);
    row.events.push({
      id: item._id,
      record: item,
      leftPct: Math.max(0, Math.min(100, left)),
      widthPct: Math.max(2.5, Math.min(100 - left, width)),
      label: `${maskName(item.name || item.customerName) || "访客"} · ${reservationSlotLabel(item)}`,
      status: item.status || "",
      tone: statusTone(item.status)
    });
  });

  return {
    openLabel: formatMinutesToTime(openSafe),
    closeLabel: formatMinutesToTime(closeSafe),
    hourMarks,
    rows: Object.values(rowMap)
  };
});

/** 全部记录表格：接口不带日期范围，状态和关键词在当前页再做防御性过滤。 */
const reservationTableRows = computed(() => {
  let rows = (state.reservations || []).slice();
  const status = String(filters.reservationStatus || "").trim();
  if (status) {
    rows = rows.filter((item) => String(item.status || "") === status);
  }
  const keyword = String(filters.reservationKeyword || "").trim().toLowerCase();
  if (keyword) {
    rows = rows.filter((item) => {
      const hay = [
        item.roomName,
        item.room,
        item.name,
        item.customerName,
        item.phone,
        item.mobile,
        item.reservationNo,
        item.status
      ].join(" ").toLowerCase();
      return hay.includes(keyword);
    });
  }
  return rows;
});

function setReservationStatusFilter(status) {
  filters.reservationStatus = status || "";
  if (state.reservationView === "list") {
    resetPageAndLoad("reservations", loadReservations);
  }
}

const dashboardInsight = computed(() => {
  const summary = state.dashboard?.summary || {};
  const revenue = Number(summary.todayRevenue ?? summary.todayOrderAmount ?? 0);
  const orderCount = Number(summary.todayOrders || 0);
  const paidOrderCount = Number(summary.todayPaidOrders || 0);
  const orderRevenue = Number(summary.todayOrderAmount || 0);
  const reservationCount = Number(summary.todayReservations || 0);
  const signupCount = Number(summary.todaySignups || 0);
  const totalCount = orderCount + reservationCount + signupCount;
  const segments = totalCount
    ? [
        { label: "茶品订单", value: Math.round((orderCount / totalCount) * 1000) / 10, className: "orders" },
        { label: "茶室预约", value: Math.round((reservationCount / totalCount) * 1000) / 10, className: "rooms" },
        { label: "活动报名", value: Math.max(0, Math.round((signupCount / totalCount) * 1000) / 10), className: "events" }
      ]
    : [
        { label: "茶品订单", value: 0, className: "orders" },
        { label: "茶室预约", value: 0, className: "rooms" },
        { label: "活动报名", value: 0, className: "events" }
      ];
  return {
    revenue,
    orderCount,
    averagePrice: paidOrderCount ? Math.round(orderRevenue / paidOrderCount) : 0,
    totalCount,
    segments
  };
});
const dashboardDonutStyle = computed(() => {
  const first = dashboardInsight.value.totalCount ? dashboardInsight.value.segments[0]?.value || 0 : 0;
  const second = first + (dashboardInsight.value.totalCount ? dashboardInsight.value.segments[1]?.value || 0 : 0);
  return {
    "--first-stop": `${first}%`,
    "--second-stop": `${Math.min(second, 100)}%`
  };
});
const activeFilterLabels = computed(() => {
  const items = [];
  const add = (label, value) => {
    const text = String(value || "").trim();
    if (text) items.push({ label, value: text });
  };
  if (state.activeTab === "catalog") {
    add("资料", filters.catalog);
    add("状态", filters.catalogShelf === "on" ? "上架" : filters.catalogShelf === "off" ? "下架" : filters.catalogShelf === "draft" ? "草稿" : "");
    add("分类", filters.catalogCategory);
    add("标记", filters.catalogFlag === "low_stock" ? "低库存" : filters.catalogFlag === "no_image" ? "缺图片" : "");
  }
  if (state.activeTab === "orders") {
    if (filters.orderQueue === "all") {
      add("视图", "全部");
    }
    if (filters.orderBizType) {
      add("业务线", ORDER_BIZ_OPTIONS.find((item) => item.value === filters.orderBizType)?.label || filters.orderBizType);
    }
    if (filters.orderQueue === "all") {
      add("状态", filters.orderStatus);
    }
    add("关键词", filters.orderKeyword);
  }
  if (state.activeTab === "afterSales") {
    add("售后", filters.afterSaleStatus);
    add("关键词", filters.afterSaleKeyword);
  }
  if (state.activeTab === "inventory") add("关键词", filters.inventoryKeyword);
  if (state.activeTab === "signups") {
    add("状态", filters.signupStatus);
    add("关键词", filters.signupKeyword);
  }
  if (state.activeTab === "customers") add("关键词", filters.customerKeyword);
  if (state.activeTab === "recharges") {
    if (filters.rechargeStatus) add("状态", filters.rechargeStatus);
    add("关键词", filters.rechargeKeyword);
  }
  if (state.activeTab === "audit") add("关键词", filters.auditKeyword);
  if (state.activeTab === "notifications") add("关键词", filters.notificationKeyword);
  return items;
});
const hasClearableFilters = computed(() => {
  if (state.activeTab === "catalog") {
    return !!(filters.catalog.trim() || filters.catalogShelf || filters.catalogCategory || filters.catalogFlag);
  }
  if (state.activeTab === "orders") {
    return !!(
      filters.orderBizType
      || filters.orderQueue !== "todo"
      || filters.orderStatus
      || filters.orderKeyword.trim()
    );
  }
  if (state.activeTab === "afterSales") return !!(filters.afterSaleStatus || filters.afterSaleKeyword.trim());
  if (state.activeTab === "inventory") return !!filters.inventoryKeyword.trim();
  if (state.activeTab === "reservations") return !!(filters.reservationStatus || filters.reservationKeyword.trim());
  if (state.activeTab === "signups") return !!(filters.signupStatus || filters.signupKeyword.trim());
  if (state.activeTab === "customers") return !!filters.customerKeyword.trim();
  if (state.activeTab === "recharges") return !!(filters.rechargeStatus || filters.rechargeKeyword.trim());
  if (state.activeTab === "audit") return !!filters.auditKeyword.trim();
  if (state.activeTab === "notifications") return !!filters.notificationKeyword.trim();
  return false;
});
const exportScopeLabel = computed(() => hasClearableFilters.value ? "按筛选导出 CSV" : "导出全部 CSV");
const showSyncBanner = computed(() => false);
const currentRecordCount = computed(() => {
  const counts = {
    dashboard: state.summary.length,
    catalog: filteredCatalog.value.length,
    orders: state.pagination.orders.total || state.orders.length,
    afterSales: state.pagination.afterSales.total || state.afterSales.length,
    inventory: state.pagination.inventory.total || state.inventoryLogs.length,
    reservations: state.pagination.reservations.total || state.reservations.length,
    signups: state.pagination.signups.total || state.signups.length,
    customers: state.pagination.customers.total || state.customers.length,
    content: state.contentItems.length,
    analytics: state.analytics?.topItems?.length || 0,
    audit: state.pagination.audit.total || state.auditLogs.length,
    notifications: state.pagination.notifications.total || state.notificationLogs.length,
    system: state.systemStatus?.checks?.length || 0,
    settings: Object.keys(state.settings || {}).length
  };
  return counts[state.activeTab] || 0;
});
const globalSearchTotal = computed(() => state.searchResults.reduce((sum, group) => sum + Number(group.total || group.items?.length || 0), 0));
const activeSavedViews = computed(() => state.savedViews[state.activeTab] || []);
/** 常用视图：有已保存视图，或当前有可保存筛选时才显示（堂饮档位表不启用） */
const canSaveActiveView = computed(() => SAVED_VIEW_TABS.has(state.activeTab) && state.collection !== "drinks");
/** 仅订单/售后/预约展示状态流；其它页不堆砌工作流卡片 */
const showWorkflowStrip = computed(() => ["orders", "afterSales", "signups"].includes(state.activeTab) && moduleWorkflowSteps.value.length > 0);
/** 顶部 KPI 仅经营首页展示，避免商品页等重复「今日」指标 */
const showMetricRow = computed(() => state.activeTab === "dashboard" && state.summary.length > 0);
/** 有筛选条件时才显示轻量筛选条（堂饮档位表不显示） */
const showActiveFilters = computed(() => activeFilterLabels.value.length > 0 && state.collection !== "drinks");
/** 常用视图：有已保存视图，或当前有可保存筛选时才显示 */
const showSavedViewsBar = computed(() => canSaveActiveView.value && (activeSavedViews.value.length > 0 || hasClearableFilters.value));
const dashboardScopeText = computed(() => {
  const scope = state.dashboard?.dataScope || {};
  const ordersRead = Number(scope.ordersRead || 0);
  const reservationsRead = Number(scope.reservationsRead || 0);
  const signupsRead = Number(scope.signupsRead || 0);
  if (!ordersRead && !reservationsRead && !signupsRead) return "暂无经营记录统计口径";
  const limited = scope.limited ? "，已达读取上限，请进入订单列表导出复核" : "";
  return `首页按最近 ${numberText(ordersRead)} 笔订单、${numberText(reservationsRead)} 条预约、${numberText(signupsRead)} 条报名统计${limited}`;
});
const analyticsScopeText = computed(() => {
  const scope = state.analytics?.scope || {};
  if (!scope.startDate || !scope.endDate) return "正在建立经营统计口径";
  const limited = scope.limited ? " · 数据量已达读取上限，请结合订单导出复核" : "";
  return `${scope.startDate} 至 ${scope.endDate} · ${scope.revenueBasis || "按支付日期统计"}${limited}`;
});
const analyticsPeriodText = computed(() => {
  const scope = state.analytics?.scope || {};
  if (!scope.startDate || !scope.endDate) return `近 ${analyticsRangeDays.value} 天`;
  return `${scope.startDate.replaceAll("-", ".")} — ${scope.endDate.replaceAll("-", ".")}`;
});
const analyticsTrendGeometry = computed(() => {
  const trend = Array.isArray(state.analytics?.trend) ? state.analytics.trend : [];
  const width = 760;
  const height = 260;
  const top = 18;
  const bottom = 34;
  const baseline = height - bottom;
  const max = Math.max(1, ...trend.map((item) => Number(item.amount || 0)));
  const points = trend.map((item, index) => {
    const x = trend.length <= 1 ? width / 2 : (index / (trend.length - 1)) * width;
    const y = top + (1 - Number(item.amount || 0) / max) * (baseline - top);
    return { ...item, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  });
  const line = points.map((point) => `${point.x},${point.y}`).join(" ");
  const area = points.length
    ? `M ${points[0].x} ${baseline} L ${points.map((point) => `${point.x} ${point.y}`).join(" L ")} L ${points[points.length - 1].x} ${baseline} Z`
    : "";
  const middle = points.length ? points[Math.floor((points.length - 1) / 2)] : null;
  return {
    width,
    height,
    baseline,
    max,
    half: max / 2,
    points,
    line,
    area,
    labels: points.length ? [points[0], middle, points[points.length - 1]].filter(Boolean) : []
  };
});
const analyticsChannels = computed(() => Array.isArray(state.analytics?.channels) ? state.analytics.channels : []);
const analyticsTopItems = computed(() => Array.isArray(state.analytics?.topItems) ? state.analytics.topItems : []);

function analyticsMoney(value) {
  const amount = Number(value || 0);
  return amount.toLocaleString("zh-CN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2
  });
}

function analyticsDeltaText(key) {
  const value = state.analytics?.comparison?.[key];
  if (value === null || value === undefined) return "上期无基数";
  if (Number(value) === 0) return "与上期持平";
  return `较上期 ${Number(value) > 0 ? "+" : ""}${numberText(value)}%`;
}

function analyticsDeltaTone(key, inverse = false) {
  const value = state.analytics?.comparison?.[key];
  if (value === null || value === undefined || Number(value) === 0) return "neutral";
  const positive = Number(value) > 0;
  return (inverse ? !positive : positive) ? "good" : "risk";
}

async function setAnalyticsRange(days) {
  const next = Number(days);
  if (![7, 30, 90].includes(next) || next === analyticsRangeDays.value) return;
  analyticsRangeDays.value = next;
  await loadAnalytics();
}
const currentFreshnessMeta = computed(() => {
  const value = state.lastLoadedAt[state.activeTab];
  if (!value) {
    return {
      text: "等待首次同步",
      title: "当前模块还没有成功读取云端数据",
      tone: "quiet"
    };
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return {
      text: "同步时间未知",
      title: "最近同步时间格式异常",
      tone: "risk"
    };
  }
  const diff = Date.now() - date.getTime();
  return {
    text: formatFreshness(value),
    title: `最近成功同步：${formatDate(value)}`,
    tone: diff > 10 * 60 * 1000 ? "risk" : ""
  };
});
const currentFreshnessText = computed(() => currentFreshnessMeta.value.text);
const currentAccessText = computed(() => state.adminProfile ? "白名单管理员" : "身份待验证");
const currentResultText = computed(() => {
  const page = state.pagination[pageKeyForTab(state.activeTab)];
  if (page && (page.total || page.pageCount > 1)) {
    return page.total ? `${pageRangeText(state.activeTab)}，每页 ${numberText(page.pageSize)}` : "0 条记录";
  }
  const prefix = hasClearableFilters.value ? "筛选后" : "当前";
  return `${prefix} ${numberText(currentRecordCount.value)} 条`;
});
const currentRiskText = computed(() => riskPolicyByTab[state.activeTab] || "关键写入保留操作痕迹");
const operationAssuranceItems = computed(() => [
  { label: "最后同步", value: currentFreshnessText.value, tone: state.loading ? "busy" : currentFreshnessMeta.value.tone, title: currentFreshnessMeta.value.title },
  { label: "访问范围", value: currentAccessText.value, tone: "" },
  { label: "结果范围", value: currentResultText.value, tone: hasClearableFilters.value ? "focus" : "" },
  { label: "风控提示", value: currentRiskText.value, tone: currentRiskText.value.includes("无写入") ? "quiet" : "risk" }
]);
const moduleWorkflowSteps = computed(() => buildWorkflowSteps(state.activeTab));

function supportsCatalogSpecs(collection = state.collection) {
  return isTeaProductsCollection(collection);
}

const emptyTeaGroup = () => ({ name: "本席可选", optionsText: "" });

function normalizeTeaGroups(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((group) => {
      if (!group || typeof group !== "object") return null;
      const name = String(group.name || group.label || "本席可选").trim().slice(0, 40) || "本席可选";
      let options = [];
      if (Array.isArray(group.options)) {
        options = group.options
          .map((item) => String(item && item.name ? item.name : item || "").trim())
          .filter(Boolean)
          .slice(0, 20);
      } else if (typeof group.optionsText === "string") {
        options = group.optionsText
          .split(/[,，、\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 20);
      }
      if (!options.length) return null;
      return { name, options, optionsText: options.join("、") };
    })
    .filter(Boolean)
    .slice(0, 8);
}

function addTeaGroup() {
  if (!Array.isArray(forms.catalog.teaGroups)) forms.catalog.teaGroups = [];
  if (forms.catalog.teaGroups.length >= 8) {
    showToast("最多 8 个茶款分组");
    return;
  }
  forms.catalog.teaGroups.push(emptyTeaGroup());
}

function removeTeaGroup(index) {
  if (!Array.isArray(forms.catalog.teaGroups)) return;
  forms.catalog.teaGroups.splice(index, 1);
}

function deriveCatalogShelfStatus(item = {}) {
  if (isCatalogRemoved(item)) return "removed";
  if (item.visible === false || item.deleted === true) {
    const status = String(item.status || "").trim();
    if (status === "草稿" || /draft/i.test(status)) return "draft";
    return "off";
  }
  return "on";
}

function applyCatalogShelfStatus(status) {
  const next = String(status || "on");
  forms.catalog.shelfStatus = next;
  if (next === "on") {
    forms.catalog.visible = true;
    forms.catalog.deleted = false;
    if (supportsProductShelf()) forms.catalog.status = "上架";
  } else if (next === "draft") {
    forms.catalog.visible = false;
    if (supportsProductShelf()) forms.catalog.status = "草稿";
  } else if (next === "off") {
    forms.catalog.visible = false;
    if (supportsProductShelf()) forms.catalog.status = "下架";
  }
}

function normalizeCatalogSpecs(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const label = String(item.label || item.unit || "").trim();
      if (!label) return null;
      // 兼容旧 stockUnits：若无独立 stock，不当作库存
      const stock = item.stock !== undefined && item.stock !== null && item.stock !== ""
        ? Math.max(0, Number(item.stock) || 0)
        : 0;
      const specRow = {
        label: label.slice(0, 40),
        weight: String(item.weight || "").trim().slice(0, 20),
        price: Math.max(0, Number(item.price) || 0),
        stock
      };
      if (item.teaCostYuan !== undefined && item.teaCostYuan !== null && item.teaCostYuan !== "") {
        specRow.teaCostYuan = Math.max(0, Math.round((Number(item.teaCostYuan) || 0) * 100) / 100);
      }
      if (item.boxCostYuan !== undefined && item.boxCostYuan !== null && item.boxCostYuan !== "") {
        specRow.boxCostYuan = Math.max(0, Math.round((Number(item.boxCostYuan) || 0) * 100) / 100);
      }
      return specRow;
    })
    .filter(Boolean)
    .slice(0, 12);
}

function syncCatalogStockFromSpecs() {
  if (!isTeaProductsCollection()) return;
  const specs = normalizeCatalogSpecs(forms.catalog.specs);
  forms.catalog.stock = specs.reduce((sum, spec) => sum + Math.max(0, Number(spec.stock) || 0), 0);
}

function addCatalogSpec() {
  if (!Array.isArray(forms.catalog.specs)) forms.catalog.specs = [];
  if (forms.catalog.specs.length >= 12) {
    showToast("最多 12 个规格");
    return;
  }
  forms.catalog.specs.push(emptyCatalogSpec());
}

function removeCatalogSpec(index) {
  if (!Array.isArray(forms.catalog.specs)) return;
  if (forms.catalog.specs.length <= 1) {
    showToast("至少保留 1 个规格");
    return;
  }
  forms.catalog.specs.splice(index, 1);
  syncCatalogPriceFromSpecs();
}

function syncCatalogPriceFromSpecs() {
  const specs = normalizeCatalogSpecs(forms.catalog.specs);
  if (!specs.length) return;
  forms.catalog.price = specs[0].price;
  if (specs[0].label) forms.catalog.unit = specs[0].label;
  syncCatalogStockFromSpecs();
}

/** 当前商品渠道下的可配置类别（按 sort；已删除不展示） */
const managedCategoriesForCollection = computed(() => {
  const channel = state.collection;
  if (channel !== "tea_products" && channel !== "drinks") return [];
  return (state.productCategories || [])
    .filter((item) => item && item.channel === channel && item.removed !== true)
    // 堂饮：只认带价格的档位，排除旧「推荐/品鉴/壶茶」空壳
    .filter((item) => {
      if (channel !== "drinks") return true;
      if (item.price === undefined || item.price === null || item.price === "") return false;
      return true;
    })
    .slice()
    .sort((a, b) => Number(a.sort || 9999) - Number(b.sort || 9999) || String(a.name || "").localeCompare(String(b.name || ""), "zh-CN"));
});

const managedCategoryNames = computed(() =>
  managedCategoriesForCollection.value
    .filter((item) => item.visible !== false)
    .map((item) => String(item.name || "").trim())
    .filter(Boolean)
);

/** 堂饮：当前选中档位的价格（提示用；0 表示未知） */
const drinkTierPrice = computed(() => {
  const tier = managedCategoriesForCollection.value.find(
    (item) => String(item.name || "").trim() === catalogCategoryChoice.value
  );
  return Math.max(0, Number(tier && tier.price) || 0);
});

/** 配置面板用：分类 + 商品数（只统计未删除） */
const managedCategoriesWithCount = computed(() =>
  managedCategoriesForCollection.value.map((cat) => {
    const name = String(cat.name || "").trim();
    let rows = state.catalogItems || [];
    if (isDrinksCollection()) rows = rows.filter(isDrinkTeaRow);
    if (isTeaProductsCollection()) {
      rows = rows.concat(
        (state.giftBoxPlans || [])
          .filter((plan) => plan.removed !== true)
          .map((plan) => Object.assign({}, plan, { __catalogSource: "giftbox" }))
      );
    }
    const productCount = rows.filter(
      (item) => !isCatalogRemoved(item) && String(item.category || "").trim() === name
    ).length;
    return Object.assign({}, cat, { productCount });
  })
);

function setCatalogCategoryFilter(name) {
  filters.catalogCategory = String(name || "").trim();
}

/** 堂饮列表行：只要档位下的茶品，不要旧「档位当商品」脏数据 */
function isDrinkTeaRow(item) {
  if (!item) return false;
  if (item.categoryId) return true;
  // 旧档位文档：有 teaGroups、且名为初见/知味…
  if (Array.isArray(item.teaGroups) && item.teaGroups.length) return false;
  if (Number(item.price) > 0 && !item.categoryId) return false;
  return !!String(item.category || "").trim();
}

const catalogCategoryOptions = computed(() => {
  // 堂饮筛选项：只认档位表，避免混入推荐/品鉴/测试等历史脏类
  if (isDrinksCollection()) {
    return managedCategoryNames.value.slice();
  }
  const set = new Set(managedCategoryNames.value);
  (state.catalogItems || []).forEach((item) => {
    const cat = String(item?.category || "").trim();
    if (cat) set.add(cat);
  });
  if (isTeaProductsCollection()) {
    (state.giftBoxPlans || []).filter((plan) => plan.removed !== true).forEach((plan) => {
      const cat = String(plan?.category || "").trim();
      if (cat) set.add(cat);
    });
  }
  return Array.from(set);
});

function categoryPresetsForCollection(collection = state.collection) {
  if (collection === "tea_products") return TEA_CATEGORY_PRESETS.slice();
  if (collection === "drinks") return DRINK_CATEGORY_PRESETS.slice();
  if (collection === "events") return EVENT_CATEGORY_PRESETS.slice();
  return [];
}

/**
 * 商品选类别：
 * - 堂饮：只选档位（初见/知味…），不混历史脏类
 * - 茶叶：可配置类别 + 历史 + 兜底
 */
const catalogCategorySelectOptions = computed(() => {
  if (state.collection === "events") {
    const presets = EVENT_CATEGORY_PRESETS.slice();
    const set = new Set(presets);
    const current = String(forms.catalog.category || "").trim();
    if (current) set.add(current);
    (state.catalogItems || []).forEach((item) => {
      const cat = String(item?.category || "").trim();
      if (cat) set.add(cat);
    });
    const ordered = [];
    presets.forEach((cat) => {
      if (set.has(cat)) {
        ordered.push(cat);
        set.delete(cat);
      }
    });
    Array.from(set).sort((a, b) => a.localeCompare(b, "zh-CN")).forEach((cat) => ordered.push(cat));
    return ordered;
  }

  // 堂饮：严格只用启用中的档位
  if (isDrinksCollection()) {
    const managed = managedCategoryNames.value;
    if (managed.length) return managed;
    return DRINK_CATEGORY_PRESETS.slice();
  }

  const managed = managedCategoryNames.value;
  const presets = managed.length ? managed : categoryPresetsForCollection();
  const set = new Set(presets);
  catalogCategoryOptions.value.forEach((cat) => set.add(cat));
  const current = String(forms.catalog.category || "").trim();
  if (current) set.add(current);
  const ordered = [];
  presets.forEach((cat) => {
    if (set.has(cat)) {
      ordered.push(cat);
      set.delete(cat);
    }
  });
  Array.from(set).sort((a, b) => a.localeCompare(b, "zh-CN")).forEach((cat) => ordered.push(cat));
  return ordered;
});

const catalogStatusSelectOptions = computed(() => {
  const base = state.collection === "events"
    ? EVENT_STATUS_OPTIONS.slice()
    : [];
  const current = String(forms.catalog.status || "").trim();
  if (current && !base.includes(current)) base.push(current);
  return base;
});

function syncCatalogCategoryChoice() {
  const cat = String(forms.catalog.category || "").trim();
  const options = catalogCategorySelectOptions.value;
  if (cat && options.includes(cat)) {
    catalogCategoryChoice.value = cat;
    return;
  }
  if (cat) {
    catalogCategoryChoice.value = SELECT_CUSTOM_VALUE;
    return;
  }
  const fallback = options[0] || "";
  catalogCategoryChoice.value = fallback || SELECT_CUSTOM_VALUE;
  if (fallback) forms.catalog.category = fallback;
}

function onCatalogCategoryChoiceChange() {
  if (catalogCategoryChoice.value === SELECT_CUSTOM_VALUE) {
    if (catalogCategorySelectOptions.value.includes(String(forms.catalog.category || "").trim())) {
      forms.catalog.category = "";
    }
    if (isDrinksCollection()) forms.catalog.categoryId = "";
    return;
  }
  forms.catalog.category = catalogCategoryChoice.value;
  syncDrinkCategoryIdFromName();
  // 堂饮：切换档位时价格自动联动为档位价（可在联动后再手动改）
  if (isDrinksCollection()) {
    forms.catalog.price = drinkTierPrice.value;
  }
}

function formatEventDateDisplay(iso) {
  const text = String(iso || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const d = new Date(`${text}T12:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}.${dd} ${WEEKDAY_LABELS[d.getDay()]}`;
}

function parseEventDateToIso(display) {
  const text = String(display || "").trim();
  if (!text) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = text.match(/^(\d{1,2})\.(\d{1,2})/);
  if (!match) return "";
  const year = new Date().getFullYear();
  const mm = String(Number(match[1])).padStart(2, "0");
  const dd = String(Number(match[2])).padStart(2, "0");
  const candidate = `${year}-${mm}-${dd}`;
  const d = new Date(`${candidate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  return candidate;
}

function normalizeEventTime(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const match = text.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return text;
  return `${String(Number(match[1])).padStart(2, "0")}:${match[2]}`;
}

function syncCatalogDateFields() {
  if (state.collection !== "events") {
    catalogDateIso.value = "";
    return;
  }
  catalogDateIso.value = parseEventDateToIso(forms.catalog.date);
  forms.catalog.time = normalizeEventTime(forms.catalog.time);
}

function onCatalogDateIsoChange() {
  const display = formatEventDateDisplay(catalogDateIso.value);
  if (display) forms.catalog.date = display;
}

const filteredCatalog = computed(() => {
  let rows = state.catalogItems || [];
  // 商城商品统一目录：普通/固定礼盒来自 tea_products，自选礼盒来自 gift_box_plans。
  if (isTeaProductsCollection()) {
    rows = rows
      .map((item) => Object.assign({}, item, { __catalogSource: "product" }))
      .concat(
        (state.giftBoxPlans || [])
          .filter((plan) => plan.removed !== true)
          .map((plan) => Object.assign({}, plan, { __catalogSource: "giftbox" }))
      );
  }
  // 堂饮：列表只展示「档位下的茶品」，不展示旧档位文档 / 测试 SKU
  if (isDrinksCollection()) {
    rows = rows.filter(isDrinkTeaRow);
  }
  const keyword = filters.catalog.trim().toLowerCase();
  if (keyword) {
    rows = rows.filter((item) => {
      const baseText = textOf(item, ["id", "name", "title", "category", "groupName", "status"]);
      return baseText.includes(keyword) || catalogProductTypeLabel(item).toLowerCase().includes(keyword);
    });
  }
  if (isTeaProductsCollection() && filters.catalogProductType) {
    rows = rows.filter((item) => catalogProductType(item) === filters.catalogProductType);
  }
  if (filters.catalogShelf === "on") {
    rows = rows.filter((item) => !isCatalogOffShelf(item) && !isCatalogRemoved(item));
  } else if (filters.catalogShelf === "off") {
    rows = rows.filter((item) => isCatalogOffShelf(item) && deriveCatalogShelfStatus(item) !== "draft");
  } else if (filters.catalogShelf === "draft") {
    rows = rows.filter((item) => deriveCatalogShelfStatus(item) === "draft");
  }
  if (filters.catalogCategory) {
    rows = rows.filter((item) => String(item.category || "").trim() === filters.catalogCategory);
  }
  if (filters.catalogFlag === "low_stock") {
    rows = rows.filter((item) => {
      if (item.stock === undefined || item.stock === null || item.stock === "") return false;
      const stock = Number(item.stock || 0);
      return stock > 0 && stock <= 5;
    });
  } else if (filters.catalogFlag === "no_image") {
    rows = rows.filter((item) => !item.image && !item.thumb);
  }
  // 商城：按业务排序，排序相同时普通商品在前、自选礼盒在后。
  if (isTeaProductsCollection()) {
    rows = rows.slice().sort((a, b) => {
      const sortDiff = (Number(a.sort) || 9999) - (Number(b.sort) || 9999);
      if (sortDiff) return sortDiff;
      const typeRank = { simple: 0, fixed_giftbox: 1, configurable_giftbox: 2 };
      const typeDiff = (typeRank[catalogProductType(a)] ?? 9) - (typeRank[catalogProductType(b)] ?? 9);
      if (typeDiff) return typeDiff;
      return String(a.name || "").localeCompare(String(b.name || ""), "zh-CN");
    });
  }
  // 堂饮：按档位 sort + 茶品 sort 排，方便对照点单左侧
  if (isDrinksCollection()) {
    const tierSort = new Map(
      managedCategoriesForCollection.value.map((tier) => [String(tier.name || "").trim(), Number(tier.sort) || 9999])
    );
    rows = rows.slice().sort((a, b) => {
      const sa = tierSort.get(String(a.category || "").trim()) ?? 9999;
      const sb = tierSort.get(String(b.category || "").trim()) ?? 9999;
      if (sa !== sb) return sa - sb;
      const ga = String(a.groupName || "").localeCompare(String(b.groupName || ""), "zh-CN");
      if (ga) return ga;
      return (Number(a.sort) || 9999) - (Number(b.sort) || 9999)
        || String(a.name || "").localeCompare(String(b.name || ""), "zh-CN");
    });
  }
  return rows;
});

const batchSelectableCatalogRows = computed(() => filteredCatalog.value.filter((item) => !isGiftBoxCatalogRow(item)));

const allFilteredCatalogSelected = computed(() => {
  const rows = batchSelectableCatalogRows.value;
  if (!rows.length) return false;
  return rows.every((item) => state.selectedCatalogIds.includes(item.id));
});

/** 表单 id 不在列表中 = 正在新建（含点「新建」后尚未保存） */
const isCreatingCatalog = computed(() => {
  const id = String(forms.catalog.id || "").trim();
  if (!id) return true;
  return !state.catalogItems.some((item) => item.id === id);
});

function workflowStep(label, value, hint = "", tone = "neutral") {
  return { label, value: String(value ?? "-"), hint, tone };
}

function countWhere(records, matcher) {
  return (records || []).filter((item) => matcher(item || {})).length;
}

function hasStatus(item, patterns, field = "status") {
  const text = String(item?.[field] || "");
  return patterns.some((pattern) => pattern.test(text));
}

function boolText(value) {
  return value ? "已启用" : "未启用";
}

function buildWorkflowSteps(tab) {
  if (tab === "orders") {
    // 待办工作台：只展示当前队列相关步骤，避免已完成干扰
    if (filters.orderQueue === "todo") {
      if (filters.orderBizType === "dinein") {
        return [
          workflowStep("待确认", countWhere(state.orders, (item) => hasStatus(item, [/待确认/])), "免支付待确认", "focus"),
          workflowStep("制作中", countWhere(state.orders, (item) => hasStatus(item, [/制作中/])), "历史制作中", "warn")
        ];
      }
      if (filters.orderBizType === "retail") {
        return [
          workflowStep("待发货", countWhere(state.orders, (item) => hasStatus(item, [/待发货/])), "填单发货", "focus"),
          workflowStep("待自提", countWhere(state.orders, (item) => hasStatus(item, [/待自提/])), "门店核销", "warn")
        ];
      }
      return [
        workflowStep("待支付", countWhere(state.orders, (item) => hasStatus(item, [/待支付/])), "跟进支付", "warn"),
        workflowStep("堂饮待办", countWhere(state.orders, (item) => hasStatus(item, [/制作中|待确认/])), "历史待确认", "neutral"),
        workflowStep("商城待办", countWhere(state.orders, (item) => hasStatus(item, [/待发货|待自提/])), "发货/自提", "focus")
      ];
    }
    return [
      workflowStep("待确认", countWhere(state.orders, (item) => hasStatus(item, [/待确认/])), "历史免支付单（如有）", "warn"),
      workflowStep("待支付", countWhere(state.orders, (item) => hasStatus(item, [/待支付/])), "需跟进支付或取消", "warn"),
      workflowStep("待履约", countWhere(state.orders, (item) => hasStatus(item, [/待发货|待自提/])), "发货/自提动作", "focus"),
      workflowStep("已发货", countWhere(state.orders, (item) => hasStatus(item, [/已发货/])), "等待完成", "good"),
      workflowStep("已完成", countWhere(state.orders, (item) => hasStatus(item, [/已完成/])), "已闭环（含堂饮）", "good"),
      workflowStep("售后关联", countWhere(state.orders, (item) => hasStatus(item, [/售后/]) || hasStatus(item, [/申请|审核|退款|拒绝|关闭|处理中/], "afterSaleStatus")), "需核对退款状态", "warn")
    ];
  }
  if (tab === "afterSales") {
    return [
      workflowStep("申请售后", countWhere(state.afterSales, (item) => hasStatus(item, [/申请售后/], "afterSaleStatus")), "用户已提交", "warn"),
      workflowStep("审核中", countWhere(state.afterSales, (item) => hasStatus(item, [/审核中|处理中/], "afterSaleStatus")), "需处理备注", "focus"),
      workflowStep("已退款", countWhere(state.afterSales, (item) => hasStatus(item, [/已退款/], "afterSaleStatus")), "状态闭环", "good"),
      workflowStep("已拒绝", countWhere(state.afterSales, (item) => hasStatus(item, [/已拒绝/], "afterSaleStatus")), "需保留原因", "danger"),
      workflowStep("已关闭", countWhere(state.afterSales, (item) => hasStatus(item, [/已关闭/], "afterSaleStatus")), "不再处理", "neutral")
    ];
  }
  if (tab === "inventory") {
    return [
      workflowStep("下单锁定", countWhere(state.inventoryLogs, (item) => hasStatus(item, [/锁定|lock/i], "type")), "未支付占用", "warn"),
      workflowStep("支付扣减", countWhere(state.inventoryLogs, (item) => hasStatus(item, [/扣减|支付|paid|deduct/i], "type")), "真实出库", "good"),
      workflowStep("取消释放", countWhere(state.inventoryLogs, (item) => hasStatus(item, [/释放|取消|release|cancel/i], "type")), "回补可售", "neutral"),
      workflowStep("人工调整", countWhere(state.inventoryLogs, (item) => hasStatus(item, [/人工|调整|manual|adjust/i], "type")), "需原因审计", "focus")
    ];
  }
  if (tab === "reservations") {
    const s = reservationDayStats.value;
    const day = state.reservationCalendarDate;
    return [
      workflowStep("当日预约", s.total, day, "focus"),
      workflowStep("待支付", s.pendingPay, "限时待付", "warn"),
      workflowStep("已确认", s.confirmed, "等待到店", "good"),
      workflowStep("未到店", s.noshow, "爽约", "warn"),
      workflowStep("已完成", s.completed, "已履约", "good"),
      workflowStep("已取消", s.cancelled, "已释放时段", "neutral")
    ];
  }
  if (tab === "signups") {
    return [
      workflowStep("待确认", countWhere(state.signups, (item) => hasStatus(item, [/待确认/])), "需确认名额", "warn"),
      workflowStep("已确认", countWhere(state.signups, (item) => hasStatus(item, [/已确认/])), "待到场", "good"),
      workflowStep("已到场", countWhere(state.signups, (item) => hasStatus(item, [/已到场/])), "已核销", "good"),
      workflowStep("未到场", countWhere(state.signups, (item) => hasStatus(item, [/未到场/])), "活动复盘", "warn"),
      workflowStep("取消/完成", countWhere(state.signups, (item) => hasStatus(item, [/已取消|已完成/])), "最终状态", "neutral")
    ];
  }
  if (tab === "catalog") {
    return [
      workflowStep("前台可见", countWhere(filteredCatalog.value, (item) => item.visible !== false && item.deleted !== true), "小程序展示", "good"),
      workflowStep("已下架", countWhere(filteredCatalog.value, (item) => item.visible === false || item.deleted === true), "前台隐藏", "neutral"),
      workflowStep("缺图片", countWhere(filteredCatalog.value, (item) => !item.image && !item.thumb), "影响质感", "warn"),
      workflowStep("低库存", countWhere(filteredCatalog.value, (item) => Number(item.stock || 0) > 0 && Number(item.stock || 0) <= 5), "需补货核对", "focus")
    ];
  }
  if (tab === "content") {
    return [
      workflowStep("启用内容", countWhere(state.contentItems, (item) => item.visible !== false), "前台展示", "good"),
      workflowStep("停用内容", countWhere(state.contentItems, (item) => item.visible === false), "前台隐藏", "neutral"),
      workflowStep("轮播", countWhere(state.contentItems, (item) => item.type === "home_carousel"), "首页首屏", "focus"),
      workflowStep("缺图片", countWhere(state.contentItems, (item) => !item.image), "需补素材", "warn")
    ];
  }
  if (tab === "customers") {
    return [
      workflowStep("有消费", countWhere(state.customers, (item) => customerSpend(item) > 0), "可运营", "good"),
      workflowStep("有预约", countWhere(state.customers, (item) => Number(item.reservations || 0) > 0), "茶室关系", "focus"),
      workflowStep("有报名", countWhere(state.customers, (item) => Number(item.signups || 0) > 0), "活动关系", "focus"),
      workflowStep("已匿名", countWhere(state.customers, (item) => item.privacyDeletedAt || item.name === "已匿名"), "隐私处理", "neutral")
    ];
  }
  if (tab === "audit") {
    return [
      workflowStep("日志数", state.auditLogs.length, "当前页", "focus"),
      workflowStep("导出动作", countWhere(state.auditLogs, (item) => hasStatus(item, [/export|导出/i], "action")), "高风险", "warn"),
      workflowStep("删除/停用", countWhere(state.auditLogs, (item) => hasStatus(item, [/delete|删除|停用|下架/i], "action")), "需复核", "danger"),
      workflowStep("配置变更", countWhere(state.auditLogs, (item) => hasStatus(item, [/settings|role|backup|配置|角色|备份/i], "action")), "治理类", "focus")
    ];
  }
  if (tab === "notifications") {
    return [
      workflowStep("发送成功", countWhere(state.notificationLogs, (item) => hasStatus(item, [/sent|success|成功|已发送/i])), "已投递", "good"),
      workflowStep("跳过", countWhere(state.notificationLogs, (item) => hasStatus(item, [/skipped|跳过/i])), "模板或订阅缺失", "warn"),
      workflowStep("失败", countWhere(state.notificationLogs, (item) => hasStatus(item, [/failed|error|失败|错误/i])), "需处理", "danger"),
      workflowStep("测试记录", countWhere(state.notificationLogs, (item) => hasStatus(item, [/test|测试/i], "kind")), "后台发起", "neutral")
    ];
  }
  if (tab === "system") {
    const summary = state.systemStatus?.summary || {};
    return [
      workflowStep("正常", numberText(summary.ok || 0), "检查通过", "good"),
      workflowStep("提醒", numberText(summary.warn || 0), "需补配置", "warn"),
      workflowStep("错误", numberText(summary.error || 0), "影响生产", "danger"),
      workflowStep("包体上限", PACKAGE_INFO.sourceSizeLimit, "预览限制", "focus")
    ];
  }
  if (tab === "settings") {
    const noticeMissing = [
      state.settings.orderPaidTemplateId,
      state.settings.orderShippedTemplateId,
      state.settings.reservationTemplateId,
      state.settings.eventTemplateId
    ].filter((value) => !String(value || "").trim()).length;
    return [
      workflowStep("微信支付", boolText(state.settings.paymentEnabled), "订单收款", state.settings.paymentEnabled ? "good" : "warn"),
      workflowStep("自提/配送", `${boolText(state.settings.pickupEnabled)} / ${boolText(state.settings.shippingEnabled)}`, "履约方式", "focus"),
      workflowStep("通知模板缺项", noticeMissing, "订阅消息", noticeMissing ? "warn" : "good"),
      workflowStep("积分倍率", state.settings.memberPointRate ?? "-", "会员规则", "neutral")
    ];
  }
  return [];
}

function textOf(item, fields) {
  return fields.map((field) => String(item?.[field] || "")).join(" ").toLowerCase();
}

function showToast(text) {
  toast.text = text;
  toast.show = true;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.show = false;
  }, 2600);
}

function setCurrentUser(user) {
  state.user = user && typeof user === "object" ? markRaw(user) : user;
}

function money(value) {
  const number = Number(value || 0);
  return Number.isInteger(number) ? String(number) : number.toFixed(2);
}

/** 门店后台需完整联系方式（自提核销/回访）；不再脱敏手机号 */
function maskPhone(value) {
  return String(value || "").trim();
}

function maskOpenid(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  return text.length > 12 ? `${text.slice(0, 6)}...${text.slice(-4)}` : `${text.slice(0, 3)}...`;
}

function maskName(value) {
  // 门店履约：姓名完整展示，便于按姓名对单
  return String(value || "").trim();
}

/** 订单列表联系人摘要：姓名 + 手机（字段兼容 consignee / name） */
function orderContactLabel(order = {}) {
  const name = String(order.consignee || order.name || order.contactName || "").trim();
  const phone = String(order.phone || order.mobile || "").trim();
  if (name && phone) {
    return `${name} · ${phone}`;
  }
  return name || phone || "未留联系人";
}

/** 业务线：优先服务端 enrich 的 bizType / bizLabel，再回退本地推断 */
function orderBizTypeOf(order = {}) {
  const raw = String(order.bizType || order.orderBizType || "").trim().toLowerCase();
  if (raw === "dinein" || raw === "dine-in" || raw === "onsite") return "dinein";
  if (raw === "retail" || raw === "mall" || raw === "shop") return "retail";
  const source = String(order.source || "").trim().toLowerCase();
  if (source === "dinein-tea-menu" || source === "onsite-cart" || source === "cart-confirm") return "dinein";
  if (source === "retail-tea-catalog") return "retail";
  const method = String(order.deliveryMethod || "").trim().toLowerCase();
  if (method === "onsite") return "dinein";
  if (method === "pickup" || method === "shipping") return "retail";
  const items = Array.isArray(order.items) ? order.items : [];
  const hasDrink = items.some((item) => item && item.type === "drink");
  const hasTea = items.some((item) => item && item.type === "tea");
  if (hasDrink && !hasTea) return "dinein";
  if (hasTea && !hasDrink) return "retail";
  return "retail";
}

function orderBizLabel(order = {}) {
  if (order.bizLabel) return String(order.bizLabel);
  return orderBizTypeOf(order) === "dinein" ? "堂饮点单" : "茶叶商城";
}

function orderFulfillmentLabel(order = {}) {
  if (order.fulfillmentLabel) return String(order.fulfillmentLabel);
  const method = String(order.deliveryMethod || "").trim().toLowerCase();
  if (method === "shipping") {
    return order.freightCollect || order.shippingPayMode === "collect" ? "快递到付" : "快递预付";
  }
  if (method === "onsite" || order.payMode === "manual") return "现场点单";
  if (method === "pickup") return "到店自提";
  return "—";
}

/** 订单行项目：礼盒自选明细（同款合并泡数） */
function orderItemGiftDetail(item = {}) {
  const options = item.options || {};
  if (item.type !== "giftbox" || !Array.isArray(options.giftSelection)) {
    return "";
  }
  const brewMap = {};
  options.giftSelection.forEach((sel) => {
    const count = Math.max(1, Number(sel.count) || 1);
    const brews = Math.max(1, Number(sel.brews) || 1);
    brewMap[sel.name] = (brewMap[sel.name] || 0) + brews * count;
  });
  const parts = Object.keys(brewMap).map((name) => `${name} ${brewMap[name]}泡`);
  return parts.length ? `自选：${parts.join("、")}` : "";
}

function isPhone(value) {
  const text = String(value || "").trim();
  return !text || /^1\d{10}$/.test(text) || /^[\d\s\-+()]{6,24}$/.test(text);
}

function isDiscountRate(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0.01 && number <= 1;
}

function isNonNegativeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0;
}

function isSafePagePath(value) {
  const text = String(value || "").trim();
  return !text || (!/[\r\n]/.test(text) && !/^(javascript|data|vbscript):/i.test(text));
}

function isUrlish(value) {
  const text = String(value || "").trim();
  return !text || text.startsWith("cloud://") || text.startsWith("http://") || text.startsWith("https://") || text.startsWith("/assets/");
}

/**
 * 茶叶年份：年份面板（与常见 DatePicker「选年」一致）
 * 范围覆盖陈茶（1950 起）～明年；可清空。
 */
const TEA_YEAR_MIN = 1950;
const TEA_YEAR_MAX = new Date().getFullYear() + 1;
const yearPickerOpen = ref(false);
const yearPickerDecade = ref(Math.floor(new Date().getFullYear() / 10) * 10);

function decadeStartForYear(yearValue) {
  const n = Number(yearValue);
  if (Number.isFinite(n) && n >= TEA_YEAR_MIN && n <= TEA_YEAR_MAX) {
    return Math.floor(n / 10) * 10;
  }
  return Math.floor(new Date().getFullYear() / 10) * 10;
}

const yearPickerCells = computed(() => {
  const start = yearPickerDecade.value;
  // 一屏 12 格：上一年 + 本十年 10 年 + 下一年（边缘可点到邻十年）
  const cells = [];
  for (let i = -1; i <= 10; i += 1) {
    const y = start + i;
    cells.push({
      year: y,
      label: String(y),
      inDecade: i >= 0 && i <= 9,
      disabled: y < TEA_YEAR_MIN || y > TEA_YEAR_MAX
    });
  }
  return cells;
});

const yearPickerRangeLabel = computed(() => {
  const start = yearPickerDecade.value;
  return `${start} – ${start + 9}`;
});

function openYearPicker() {
  yearPickerDecade.value = decadeStartForYear(forms.catalog.year);
  yearPickerOpen.value = true;
}

function closeYearPicker() {
  yearPickerOpen.value = false;
}

function toggleYearPicker() {
  if (yearPickerOpen.value) closeYearPicker();
  else openYearPicker();
}

function shiftYearPickerDecade(delta) {
  const next = yearPickerDecade.value + delta;
  const minDecade = Math.floor(TEA_YEAR_MIN / 10) * 10;
  const maxDecade = Math.floor(TEA_YEAR_MAX / 10) * 10;
  yearPickerDecade.value = Math.min(maxDecade, Math.max(minDecade, next));
}

function selectTeaYear(year) {
  if (year === "" || year === null || year === undefined) {
    forms.catalog.year = "";
    closeYearPicker();
    return;
  }
  const y = Number(year);
  if (!Number.isFinite(y) || y < TEA_YEAR_MIN || y > TEA_YEAR_MAX) return;
  forms.catalog.year = String(y);
  closeYearPicker();
}

function assertText(value, message) {
  if (!String(value || "").trim()) throw new Error(message);
}

function assertNonNegative(value, message) {
  if (!Number.isFinite(Number(value)) || Number(value) < 0) throw new Error(message);
}

function openActionDialog(options) {
  if (actionDialogResolve) {
    actionDialogResolve(false);
  }
  const choices = Array.isArray(options.choices) ? options.choices : [];
  Object.assign(actionDialog, {
    open: true,
    mode: options.mode || "confirm",
    title: options.title || "确认操作",
    message: options.message || "",
    expected: String(options.expected || "").trim(),
    input: String(options.defaultInput || ""),
    reason: "",
    productSummary: "",
    teaCostYuan: "",
    boxCostYuan: "",
    choice: choices[0]?.value || options.defaultChoice || "",
    choices,
    amount: options.defaultAmount != null ? String(options.defaultAmount) : "",
    direction: options.direction || "debit",
    amountLabel: options.amountLabel || "退款金额（元）",
    showAmountWhen: options.showAmountWhen || "partial",
    maxAmount: Number(options.maxAmount) || 0,
    inputLabel: options.inputLabel || "",
    confirmText: options.confirmText || "确认",
    cancelText: options.cancelText || "取消",
    danger: options.danger === true,
    error: ""
  });
  return new Promise((resolve) => {
    actionDialogResolve = resolve;
    window.setTimeout(() => {
      document.querySelector(".action-dialog input, .action-dialog textarea, .action-dialog select")?.focus();
    }, 30);
  });
}

function closeActionDialog(value) {
  const resolve = actionDialogResolve;
  actionDialogResolve = null;
  actionDialog.open = false;
  if (resolve) resolve(value);
}

function submitActionDialog() {
  actionDialog.error = "";
  if (actionDialog.mode === "typed" && actionDialog.expected && actionDialog.input.trim() !== actionDialog.expected) {
    actionDialog.error = "输入内容与确认值不一致";
    return;
  }
  if (actionDialog.mode === "input") {
    const input = actionDialog.input.trim();
    if (!input) {
      actionDialog.error = "请填写名称";
      return;
    }
    closeActionDialog(input);
    return;
  }
  if (actionDialog.mode === "reason") {
    const reason = actionDialog.reason.trim();
    if (!reason) {
      actionDialog.error = "请填写操作原因";
      return;
    }
    closeActionDialog(reason);
    return;
  }
  if (actionDialog.mode === "choice_reason") {
    if (!actionDialog.choice) {
      actionDialog.error = "请选择处理方式";
      return;
    }
    const reason = actionDialog.reason.trim();
    if (!reason) {
      actionDialog.error = "请填写操作原因";
      return;
    }
    let amount = null;
    const needAmount = actionDialog.showAmountWhen && actionDialog.choice === actionDialog.showAmountWhen;
    if (needAmount) {
      amount = Number(actionDialog.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        actionDialog.error = "请填写有效的退款金额";
        return;
      }
      if (actionDialog.maxAmount > 0 && amount > actionDialog.maxAmount + 0.001) {
        actionDialog.error = `退款金额不能超过 ¥${actionDialog.maxAmount}`;
        return;
      }
    }
    closeActionDialog({ choice: actionDialog.choice, reason, amount });
    return;
  }
  if (actionDialog.mode === "balance_adjust") {
    const amount = Number(actionDialog.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      actionDialog.error = "请填写有效的调整金额";
      return;
    }
    const reason = actionDialog.reason.trim();
    if (!reason) {
      actionDialog.error = "请填写操作原因（如：礼盒 398 元，非目录商品）";
      return;
    }
    closeActionDialog({
      direction: actionDialog.direction,
      amount,
      reason,
      productSummary: String(actionDialog.productSummary || "").trim(),
      teaCostYuan: actionDialog.teaCostYuan === "" ? null : Number(actionDialog.teaCostYuan),
      boxCostYuan: actionDialog.boxCostYuan === "" ? null : Number(actionDialog.boxCostYuan)
    });
    return;
  }
  closeActionDialog(true);
}

function cancelActionDialog() {
  if (actionDialog.mode === "reason") {
    closeActionDialog("");
    return;
  }
  if (actionDialog.mode === "choice_reason" || actionDialog.mode === "balance_adjust") {
    closeActionDialog(null);
    return;
  }
  closeActionDialog(false);
}

function promptTextValue(title, message, defaultInput = "") {
  return openActionDialog({
    mode: "input",
    title,
    message,
    defaultInput,
    inputLabel: "名称",
    confirmText: "保存",
    cancelText: "取消"
  });
}

function requireTypedConfirm(label, expected) {
  const text = String(expected || "").trim();
  return openActionDialog({
    mode: text ? "typed" : "confirm",
    title: "确认高风险操作",
    message: label,
    expected: text,
    confirmText: text ? "我已输入，继续" : "确认继续",
    danger: true
  });
}

function promptActionReason(label) {
  return openActionDialog({
    mode: "reason",
    title: "填写操作原因",
    message: `${label}。该原因会写入审计日志。`,
    confirmText: "记录并继续",
    danger: true
  });
}

/** 选择项 + 原因（茶室取消退款策略等）；可选 amount 字段 */
function promptChoiceWithReason({ title, message, choices, confirmText, danger = true, showAmountWhen, maxAmount, defaultAmount, amountLabel }) {
  return openActionDialog({
    mode: "choice_reason",
    title: title || "选择处理方式",
    message: message || "",
    choices: choices || [],
    confirmText: confirmText || "确认",
    danger,
    showAmountWhen: showAmountWhen || "",
    maxAmount: maxAmount || 0,
    defaultAmount,
    amountLabel
  });
}

function getReservationCancelAdvanceHours() {
  return Math.max(1, Math.min(168, Number(state.settings?.reservationCancelAdvanceHours) || 12));
}

function reservationPaid(row) {
  if (!row) return false;
  return (
    row.payStatus === "paid" ||
    row.payStatus === "partial_refunded" ||
    row.payStatus === "paid_retained" ||
    Boolean(row.transactionId)
  );
}

function reservationRemainingRefundYuan(row) {
  const total = Number(row?.total != null ? row.total : row?.price) || 0;
  const refunded = Number(row?.refundAmount) || 0;
  return Math.max(0, Math.round((total - refunded) * 100) / 100);
}

function reservationStartMs(row) {
  const day = String(row?.day || "").trim();
  const time = String(row?.time || row?.slot || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{1,2}:\d{2}$/.test(time)) {
    return NaN;
  }
  return new Date(`${day}T${time.padStart(5, "0")}:00+08:00`).getTime();
}

function reservationInAutoRefundWindow(row) {
  const startMs = reservationStartMs(row);
  if (!Number.isFinite(startMs)) return false;
  return startMs - Date.now() >= getReservationCancelAdvanceHours() * 60 * 60 * 1000;
}

/** 按状态机返回可用后台操作 */
function reservationAdminActions(row) {
  if (!row) return [];
  const status = row.status || "";
  const paid = reservationPaid(row);
  const remaining = reservationRemainingRefundYuan(row);
  const actions = [];
  if (status === "异常待处理" && paid) {
    actions.push({ key: "restore", label: "恢复已确认", status: "已确认", kind: "secondary" });
  }
  if ((status === "已确认" || status === "待确认") && paid) {
    actions.push({ key: "complete", label: "服务完成", status: "已完成", kind: "secondary" });
    actions.push({ key: "noshow", label: "未到店", status: "未到店", kind: "secondary" });
  }
  if (["待支付", "已确认", "待确认", "异常待处理"].includes(status)) {
    actions.push({ key: "cancel", label: "取消预约", status: "已取消", kind: "danger" });
  }
  if (status === "已完成" && paid && remaining > 0 && row.payStatus !== "refunding") {
    actions.push({ key: "aftersale", label: "售后退款", status: "", kind: "danger" });
  }
  return actions;
}

/** 兼容现有按钮显隐：通过管理员白名单验证后统一拥有全部后台能力。 */
function hasPermission() {
  return Boolean(state.adminProfile) && !state.adminProfileError;
}

function canAccessTab(tab) {
  return Boolean(navItemMap[tab]) && hasPermission();
}

function customerDisplayName(customer) {
  return maskName(customer?.name) || maskPhone(customer?.phone) || maskOpenid(customer?.openid || customer?.id) || "访客";
}

function customerLevel(customer) {
  if (customer?.levelName) return customer.levelName;
  if (Array.isArray(customer?.tags) && customer.tags[0]) return customer.tags[0];
  return customer?.tag || "会员";
}

function customerSpend(customer) {
  return Number(customer?.totalSpend ?? customer?.spend ?? 0);
}

function customerLatestAt(customer) {
  return customer?.latestAt || customer?.lastSeenAt || "";
}

function numberText(value) {
  return Number(value || 0).toLocaleString("zh-CN");
}

function pageMetaFor(key) {
  return state.pagination[key] || createPageState();
}

function pagePayload(key) {
  const page = pageMetaFor(key);
  return {
    page: page.page || 1,
    pageSize: page.pageSize || 20
  };
}

function setPageMeta(key, meta = {}) {
  if (!state.pagination[key]) {
    state.pagination[key] = createPageState();
  }
  Object.assign(state.pagination[key], {
    page: Number(meta.page) || 1,
    pageSize: Number(meta.pageSize) || state.pagination[key].pageSize || 20,
    total: Number(meta.total) || 0,
    pageCount: Math.max(1, Number(meta.pageCount) || 1)
  });
}

function resetPage(key) {
  if (!state.pagination[key]) return;
  state.pagination[key].page = 1;
}

function resetPageAndLoad(key, loader) {
  resetPage(key);
  loader();
}

function pageRangeText(key) {
  const page = pageMetaFor(key);
  if (!page.total) return "0 / 0";
  const start = (page.page - 1) * page.pageSize + 1;
  const end = Math.min(page.total, page.page * page.pageSize);
  return `${numberText(start)}-${numberText(end)} / ${numberText(page.total)}`;
}

function changePage(key, delta, loader) {
  const page = pageMetaFor(key);
  const next = Math.min(Math.max(1, page.page + delta), page.pageCount || 1);
  if (next === page.page) return;
  page.page = next;
  loader();
}

function metricValue(card) {
  const text = numberText(card.value);
  return /金额|营业额/.test(card.label) ? `¥ ${text}` : text;
}

function metricIcon(card, index) {
  return card.icon || fallbackMetricIcons[index % fallbackMetricIcons.length];
}

function buildDashboardSummaryCards(summary = {}) {
  return [
    { label: "今日预约（茶室）", value: summary.todayReservations || 0, meta: "茶室", tone: "green", icon: CalendarCheck, delta: "今日已记录" },
    { label: "今日活动报名", value: summary.todaySignups || 0, meta: "活动", tone: "moss", icon: TicketPercent, delta: "今日新增" },
    { label: "今日订单金额", value: Number(summary.todayOrderAmount || 0), meta: "订单", tone: "gold", icon: BadgeDollarSign, delta: "今日已付净额" },
    { label: "今日新增用户", value: summary.newCustomers || 0, meta: "用户", tone: "ink", icon: UserPlus, delta: "今日首次到访" },
    { label: "本月营业额", value: Number(summary.monthRevenue || 0), meta: "经营", tone: "sand", icon: CircleDollarSign, delta: "本月实付净额" }
  ];
}

function displayName(item) {
  return item?.name || item?.title || item?.orderNo || item?.id || "未命名";
}

/** 列表列文案随资料类型变化（库存 ≠ 名额） */
const catalogTableCols = computed(() => {
  if (isDrinksCollection()) {
    return {
      name: "茶品",
      category: "档位",
      price: "价格",
      meta: "分组/说明",
      stock: "—",
      stockMode: "none"
    };
  }
  if (state.collection === "events") {
    return {
      name: "活动",
      category: "分类",
      price: "价格",
      meta: "时间",
      stock: "报名/名额",
      stockMode: "quota"
    };
  }
  // 商城商品（普通商品、固定礼盒、自选礼盒共用）
  return {
    name: "商品",
    category: "分类",
    price: "价格",
    meta: "规格/配置",
    stock: "库存",
    stockMode: "stock"
  };
});

function displayInventory(item) {
  if (!item) return "-";
  const mode = catalogTableCols.value.stockMode;
  if (mode === "none") return "—";
  if (mode === "quota" || (item.quota !== undefined && state.collection === "events")) {
    const signed = Math.max(0, Number(item.signed) || 0);
    const quota = Math.max(0, Number(item.quota) || 0);
    return `${signed} / ${quota}`;
  }
  if (mode === "stock" || item.stock !== undefined) {
    const stock = Math.max(0, Number(item.stock) || 0);
    const locked = Math.max(0, Number(item.lockedStock) || 0);
    const sold = Math.max(0, Number(item.soldStock) || 0);
    const available = Math.max(0, stock - locked - sold);
    if (locked > 0 || sold > 0) {
      return `可售 ${available}（总 ${stock}）`;
    }
    return String(available);
  }
  return "-";
}

function displayCatalogCategory(item) {
  if (!item) return "-";
  return item.category || "-";
}

function giftBoxCatalogPrice(item) {
  const prices = (item?.pool || []).map((tea) => Math.max(0, Number(tea.priceFen) || 0)).filter((price) => price > 0);
  if (!prices.length) return "-";
  const minPriceFen = Math.min(...prices);
  if (item.priceMode === "whole_box") return `¥${money(minPriceFen / 100)} 起`;
  const selection = item.selection || {};
  const minTypes = Math.max(1, Number(selection.minTypes) || 1);
  const brewsPerType = Math.max(1, Number(selection.brewsPerType) || 1);
  const totalFen = minPriceFen * minTypes * brewsPerType + Math.max(0, Number(item.boxFeeFen) || 0);
  return `¥${money(totalFen / 100)} 起`;
}

function displayCatalogPrice(item) {
  if (!item) return "-";
  if (isGiftBoxCatalogRow(item)) return giftBoxCatalogPrice(item);
  if (isDrinksCollection()) {
    // 茶品有独立价则显示独立价；否则显示档位价
    const own = Number(item.price) || 0;
    if (own > 0) return `¥${money(own)}`;
    const tier = managedCategoriesForCollection.value.find(
      (cat) => String(cat.name || "").trim() === String(item.category || "").trim()
    );
    const tierPrice = Number(tier && tier.price) || 0;
    return tierPrice > 0 ? `¥${money(tierPrice)}（档位）` : "-";
  }
  if (item.price !== undefined && item.price !== null && item.price !== "") {
    return `¥${money(item.price)}`;
  }
  return "-";
}

function parseRequiredCostYuan(value, label) {
  if (value === "" || value === null || value === undefined) {
    throw new Error(`请填写${label}（无成本请填 0）`);
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`${label}必须为不小于 0 的数字`);
  }
  return Math.max(0, Math.round(num * 100) / 100);
}

function formatCostRange(values) {
  const nums = (values || []).map((v) => Math.max(0, Number(v) || 0));
  if (!nums.length) return "¥0.00";
  const minVal = Math.min(...nums);
  const maxVal = Math.max(...nums);
  return minVal === maxVal ? `¥${money(minVal)}` : `¥${money(minVal)} ~ ¥${money(maxVal)}`;
}

function displayCatalogCost(item) {
  if (!item) return "-";
  if (isGiftBoxCatalogRow(item)) {
    const boxCost = item.boxCostFen !== undefined && item.boxCostFen !== null ? Math.max(0, Number(item.boxCostFen) || 0) / 100 : 0;
    const poolCosts = (item.pool || []).map((t) => (t && t.teaCostFen !== undefined && t.teaCostFen !== null ? Math.max(0, Number(t.teaCostFen) || 0) / 100 : 0));
    if (!poolCosts.length) return `盒 ¥${money(boxCost)}`;
    return `盒 ¥${money(boxCost)} / 茶 ${formatCostRange(poolCosts)}`;
  }
  if (isDrinksCollection()) {
    const teaCost = item.teaCostYuan !== undefined && item.teaCostYuan !== null && item.teaCostYuan !== ""
      ? Math.max(0, Number(item.teaCostYuan) || 0)
      : 0;
    return `¥${money(teaCost)}`;
  }
  const fallbackTea = item.teaCostYuan !== undefined && item.teaCostYuan !== null && item.teaCostYuan !== ""
    ? Math.max(0, Number(item.teaCostYuan) || 0)
    : 0;
  const fallbackBox = item.boxCostYuan !== undefined && item.boxCostYuan !== null && item.boxCostYuan !== ""
    ? Math.max(0, Number(item.boxCostYuan) || 0)
    : 0;
  const specs = Array.isArray(item.specs) && item.specs.length ? item.specs : [{ teaCostYuan: fallbackTea, boxCostYuan: fallbackBox }];
  const teaCosts = specs.map((s) => (
    s && s.teaCostYuan !== undefined && s.teaCostYuan !== null && s.teaCostYuan !== ""
      ? Math.max(0, Number(s.teaCostYuan) || 0)
      : fallbackTea
  ));
  if (catalogProductType(item) === "fixed_giftbox") {
    const boxCosts = specs.map((s) => (
      s && s.boxCostYuan !== undefined && s.boxCostYuan !== null && s.boxCostYuan !== ""
        ? Math.max(0, Number(s.boxCostYuan) || 0)
        : fallbackBox
    ));
    return `茶 ${formatCostRange(teaCosts)} / 盒 ${formatCostRange(boxCosts)}`;
  }
  return formatCostRange(teaCosts);
}

function displayCatalogMeta(item) {
  if (!item) return "-";
  if (isGiftBoxCatalogRow(item)) {
    return `${giftBoxSelectionLabel(item)} · 茶池 ${(item.pool || []).length} 款`;
  }
  if (isDrinksCollection()) {
    return [item.groupName, item.subtitle].filter(Boolean).join(" · ") || "-";
  }
  if (state.collection === "events") {
    return [item.date, item.time].filter(Boolean).join(" ") || "-";
  }
  if (Array.isArray(item.specs) && item.specs.length) return `${item.specs.length} 个`;
  return item.unit || "-";
}

function editProductCenterRow(item) {
  if (isGiftBoxCatalogRow(item)) {
    openGiftBoxEditor(item);
    return;
  }
  editCatalog(item);
}

function isProductCenterRowSelected(item) {
  if (isGiftBoxCatalogRow(item)) return state.giftBoxEditorOpen && giftBoxForm.id === item.id;
  return state.catalogDrawerOpen && state.selectedCatalogId === item.id;
}

function productCenterStatusLabel(item) {
  if (isGiftBoxCatalogRow(item)) {
    if (item.removed === true) return "已删除";
    return item.visible === false ? "已下架" : "上架";
  }
  return catalogStatusLabel(item);
}

function productCenterStatusTone(item) {
  if (isGiftBoxCatalogRow(item)) return item.removed === true || item.visible === false ? "neutral" : "good";
  return isCatalogRemoved(item) || isCatalogOffShelf(item) || deriveCatalogShelfStatus(item) === "draft" ? "neutral" : "good";
}

function removeProductCenterRow(item) {
  return isGiftBoxCatalogRow(item) ? removeGiftBoxPlanItem(item) : removeCatalog(item);
}

function catalogComparableValue(field, item = {}) {
  if (["price", "stock", "quota", "signed"].includes(field)) return Number(item[field] || 0);
  if (["visible", "deleted"].includes(field)) return item[field] === true;
  return String(item[field] || "").trim();
}

function hasSensitiveCatalogChange(existing, next) {
  if (!existing) return false;
  const fieldChanged = ["price", "stock", "quota", "signed", "status", "visible", "deleted"].some(
    (field) => catalogComparableValue(field, existing) !== catalogComparableValue(field, next)
  );
  if (fieldChanged) return true;
  const prevSpecs = JSON.stringify(normalizeCatalogSpecs(existing.specs));
  const nextSpecs = JSON.stringify(normalizeCatalogSpecs(next.specs));
  return prevSpecs !== nextSpecs;
}

function toggleCatalogRowSelect(id, checked) {
  const key = String(id || "");
  if (!key) return;
  const set = new Set(state.selectedCatalogIds);
  if (checked) set.add(key);
  else set.delete(key);
  state.selectedCatalogIds = Array.from(set);
}

function toggleSelectAllFilteredCatalog(checked) {
  if (!checked) {
    state.selectedCatalogIds = [];
    return;
  }
  state.selectedCatalogIds = batchSelectableCatalogRows.value.map((item) => item.id).filter(Boolean);
}

function clearCatalogSelection() {
  state.selectedCatalogIds = [];
}

async function batchCatalogShelf(action) {
  // action: off | on
  if (!hasPermission("catalog.write")) {
    showToast("当前角色无权修改商品");
    return;
  }
  const ids = state.selectedCatalogIds.slice();
  if (!ids.length) {
    showToast("请先勾选商品");
    return;
  }
  const restore = action === "on";
  const label = restore ? "批量恢复上架" : "批量下架";
  if (!restore && !(await requireTypedConfirm(`确认下架选中的 ${ids.length} 件资料？`, String(ids.length)))) return;
  const reason = await promptActionReason(`${label} ${ids.length} 件`);
  if (!reason) return;
  await withLoading(label, async () => {
    for (const id of ids) {
      const item = state.catalogItems.find((row) => row.id === id);
      if (!item || isCatalogRemoved(item)) continue;
      const isOff = isCatalogOffShelf(item);
      if (restore && !isOff) continue;
      if (!restore && isOff) continue;
      await callFunction("manageCatalog", {
        action: restore ? "restore" : "delete",
        collection: state.collection,
        id,
        reason
      });
    }
    clearCatalogSelection();
    showToast(restore ? "已批量恢复" : "已批量下架");
    invalidateCatalogCache(state.collection);
    await loadCatalog({ force: true });
  });
}

/** 后台预览：cloud:// 转公有 CDN；本地 /assets 走相对路径 */
function displayImage(src) {
  const raw = String(src || "").trim();
  if (!raw) return "";
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  if (raw.startsWith("/assets/")) return `..${raw}`;
  if (raw.startsWith("cloud://")) {
    // cloud://envId.bucket/path -> https://bucket.tcb.qcloud.la/path
    const slash = raw.indexOf("/", "cloud://".length);
    if (slash > 0) {
      const filePath = raw.slice(slash + 1);
      return `https://636c-cloudbase-d2gq023qn50e9d82f-1458290161.tcb.qcloud.la/${filePath}`;
    }
  }
  return raw;
}

function formatDate(value) {
  if (!value) return "未记录";
  const raw = value?.$date || (value?.seconds ? value.seconds * 1000 : value);
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", { hour12: false });
}

function formatFreshness(value) {
  if (!value) return "等待首次同步";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "同步时间未知";
  const diff = Date.now() - date.getTime();
  if (diff < 15000) return "刚刚同步";
  if (diff < 60000) return `${Math.max(1, Math.floor(diff / 1000))} 秒前`;
  if (diff < 3600000) return `${Math.max(1, Math.floor(diff / 60000))} 分钟前`;
  return formatDate(value);
}

function statusTone(value) {
  const text = String(value || "");
  if (/失败|拒绝|取消|关闭|停用|下架|错误|异常|failed|error/i.test(text)) return "danger";
  if (/待|申请|审核|处理中|未到场|提醒|跳过|pending|skipped|warn/i.test(text)) return "warn";
  if (/已完成|completed/i.test(text)) return "complete";
  if (/已支付|已发货|已确认|已退款|已到场|已使用|成功|启用|上架|success|sent|ok/i.test(text)) return "good";
  return "neutral";
}

function addTimeline(items, time, title, detail, tone = "") {
  if (!time) return;
  items.push({ time, title, detail, tone });
}

function orderTimeline(order) {
  if (!order) return [];
  const items = [];
  addTimeline(items, order.createdAt, "订单创建", order.orderNo || order._id, "neutral");
  addTimeline(items, order.paidAt || order.payAt || order.paymentAt, "支付确认", order.payStatus || "paid", "good");
  addTimeline(items, order.shippedAt, "已发货", [order.trackingCompany, order.trackingNo].filter(Boolean).join(" · ") || "后台标记发货", "good");
  addTimeline(items, order.completedAt, "履约完成", order.fulfillmentStatus || order.status, "good");
  addTimeline(items, order.afterSaleUpdatedAt, "售后更新", `${order.afterSaleStatus || ""}${order.refundAmount ? ` · ¥${money(order.refundAmount)}` : ""}`, "warn");
  addTimeline(items, order.updatedAt, "最近更新", order.status || "状态已更新", "neutral");
  return items.sort((a, b) => new Date(a.time?.$date || a.time?.seconds * 1000 || a.time || 0) - new Date(b.time?.$date || b.time?.seconds * 1000 || b.time || 0));
}

function recordTimeline(record) {
  if (!record) return [];
  const items = [];
  addTimeline(items, record.createdAt, "记录创建", record.status || "已提交", "neutral");
  addTimeline(items, record.updatedAt, "状态更新", record.status || "已更新", "good");
  addTimeline(items, record.privacyDeletedAt, "隐私删除", "个人信息已匿名化", "warn");
  return items.sort((a, b) => new Date(a.time?.$date || a.time?.seconds * 1000 || a.time || 0) - new Date(b.time?.$date || b.time?.seconds * 1000 || b.time || 0));
}

function customerActivityTone(activity) {
  const status = String(activity?.status || "");
  if (/待|申请|审核|异常|拒绝|取消/.test(status)) return "warn";
  if (/已支付|已发货|已完成|已确认|已到场|已使用/.test(status)) return "good";
  return "neutral";
}

function customerTimeline(customer) {
  const typeLabel = { order: "订单", reservation: "预约", signup: "报名" };
  return (customer?.recentActivity || []).map((activity) => {
    const amount = activity.amount ? `¥${money(activity.amount)}` : "";
    const detail = [activity.status, activity.meta, amount].filter(Boolean).join(" · ");
    return {
      time: activity.time,
      title: `${typeLabel[activity.type] || "互动"} · ${activity.title || "记录"}`,
      detail: detail || "已记录",
      tone: customerActivityTone(activity)
    };
  });
}

function memberRechargeStatus(status) {
  const labels = { paid: "已到账", pending: "待支付", failed: "失败", cancelled: "已取消", expired: "已过期" };
  return labels[status] || status || "待确认";
}

function memberTimeline(member) {
  const entries = [];
  (member?.recentRecharges || []).forEach((row) => {
    const status = memberRechargeStatus(row.status);
    entries.push({
      time: row.time,
      title: row.title || "会员充值",
      detail: [`实付 ¥${money(row.principal)}`, row.bonus ? `赠送 ¥${money(row.bonus)}` : "", `到账 ¥${money(row.credit)}`, status].filter(Boolean).join(" · "),
      tone: status === "已到账" ? "good" : status === "待支付" ? "warn" : "danger"
    });
  });
  (member?.recentOrders || []).forEach((row) => {
    entries.push({
      time: row.time,
      title: row.orderNo ? `消费订单 ${row.orderNo}` : "消费订单",
      detail: [`¥${money(row.amount)}`, row.status].filter(Boolean).join(" · "),
      tone: customerActivityTone(row)
    });
  });
  (member?.walletLedger || []).filter((row) => !/recharge/i.test(row.type || "")).forEach((row) => {
    const amount = Number(row.amount || 0);
    entries.push({
      time: row.time,
      title: row.label || "余额变动",
      detail: [amount ? `${amount > 0 ? "+" : "-"}¥${money(Math.abs(amount))}` : "", row.balanceAfter === null ? "" : `余额 ¥${money(row.balanceAfter)}`].filter(Boolean).join(" · "),
      tone: amount < 0 ? "neutral" : "good"
    });
  });
  return entries
    .sort((a, b) => new Date(b.time?.$date || b.time?.seconds * 1000 || b.time || 0) - new Date(a.time?.$date || a.time?.seconds * 1000 || a.time || 0))
    .slice(0, 12);
}

function customerSignal(customer) {
  if (!customer) {
    return { title: "暂无用户", detail: "选择用户后显示最近互动和运营判断。" };
  }
  const activity = customer.recentActivity || [];
  const pending = activity.find((item) => /待支付|制作中|待发货|待自提|待确认|申请售后|审核中/.test(String(item.status || "")));
  if (pending) {
    return { title: "需要跟进", detail: `${pending.title || "最近互动"} 处于「${pending.status}」状态。` };
  }
  if (customerSpend(customer) >= 3000) {
    return { title: "高价值用户", detail: "累计消费较高，可优先安排专属茶席、活动邀约或会员关怀。" };
  }
  if (Number(customer.reservations || 0) > 0 && Number(customer.signups || 0) > 0) {
    return { title: "深度体验用户", detail: "同时参与茶室预约和活动报名，适合持续运营和复访提醒。" };
  }
  if (!activity.length) {
    return { title: "资料待补全", detail: "暂无订单、预约或报名记录，后续互动会自动进入时间线。" };
  }
  return { title: "普通活跃用户", detail: "最近互动正常，可按消费、预约和报名记录继续服务。" };
}

function auditText(value) {
  if (value === undefined || value === null || value === "") return "-";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function auditChangeEntries(log) {
  const changes = log?.detail?.changes || {};
  return Object.keys(changes).map((field) => ({
    field,
    before: auditText(changes[field]?.before),
    after: auditText(changes[field]?.after)
  }));
}

function auditSummary(log) {
  const detail = log?.detail || {};
  const subject = [
    detail.orderNo,
    detail.collection && detail.id ? `${detail.collection}/${detail.id}` : "",
    detail.key,
    detail.subject,
    detail.cloudPath,
    detail.title || detail.name
  ].filter(Boolean)[0];
  const changes = auditChangeEntries(log).length;
  const pieces = [];
  if (subject) pieces.push(subject);
  if (detail.status || detail.afterSaleStatus) pieces.push(detail.status || detail.afterSaleStatus);
  if (changes) pieces.push(`${changes} 项变更`);
  return pieces.join(" · ") || "已记录操作详情";
}

function normalizeAuth(app) {
  if (app.auth && typeof app.auth.getSession === "function") return app.auth;
  if (typeof app.auth === "function") return app.auth({ persistence: "local" });
  return app.auth;
}

function sanitizeFileName(name) {
  return String(name || "image").replace(/[^\w.-]/g, "_");
}

const IMAGE_UPLOAD_TARGET_BYTES = 250 * 1024;
/** 压不下来的大图（截图等）二次兜底：直接按质量阶梯缩到目标内 */
const IMAGE_UPLOAD_FALLBACK_EDGES = [900, 750, 600];
const IMAGE_UPLOAD_QUALITY_STEPS = [0.82, 0.74, 0.66, 0.58];

function formatUploadSize(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  return value >= 1024 * 1024
    ? `${(value / 1024 / 1024).toFixed(1)}MB`
    : `${Math.max(1, Math.round(value / 1024))}KB`;
}

function loadUploadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("图片读取失败，请更换图片后重试"));
    };
    image.src = url;
  });
}

function canvasToJpegBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("图片压缩失败，请更换图片后重试"));
    }, "image/jpeg", quality);
  });
}

async function optimizeUploadImage(file, target) {
  const type = String(file?.type || "").toLowerCase();
  if (!type.startsWith("image/") || type === "image/gif" || type === "image/svg+xml") {
    return file;
  }

  const image = await loadUploadImage(file);
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) {
    throw new Error("无法读取图片尺寸，请更换图片后重试");
  }

  const maxEdge = target === "content" ? 1200 : 900;
  // 文件体积小不代表解码成本低；尺寸超标时仍要缩小像素边长。
  if (file.size <= IMAGE_UPLOAD_TARGET_BYTES && Math.max(sourceWidth, sourceHeight) <= maxEdge) {
    return file;
  }
  const initialScale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
  let bestBlob = null;

  for (let index = 0; index < IMAGE_UPLOAD_QUALITY_STEPS.length; index += 1) {
    const scale = initialScale * Math.pow(0.88, index);
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("当前浏览器不支持图片压缩");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    bestBlob = await canvasToJpegBlob(canvas, IMAGE_UPLOAD_QUALITY_STEPS[index]);
    if (bestBlob.size <= IMAGE_UPLOAD_TARGET_BYTES) break;
  }

  // 截图类内容复杂：按质量阶梯仍超限时，缩小尺寸兜底（保证上传的图 < 目标体积）
  if (bestBlob && bestBlob.size > IMAGE_UPLOAD_TARGET_BYTES) {
    for (const edge of IMAGE_UPLOAD_FALLBACK_EDGES) {
      const scale = Math.min(1, edge / Math.max(sourceWidth, sourceHeight));
      const width = Math.max(1, Math.round(sourceWidth * scale));
      const height = Math.max(1, Math.round(sourceHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) break;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      bestBlob = await canvasToJpegBlob(canvas, 0.72);
      if (bestBlob.size <= IMAGE_UPLOAD_TARGET_BYTES) break;
    }
  }

  if (!bestBlob || bestBlob.size >= file.size) {
    return file;
  }
  const baseName = String(file.name || "image").replace(/\.[^.]+$/, "") || "image";
  return new File([bestBlob], `${baseName}.jpg`, {
    type: "image/jpeg",
    lastModified: Date.now()
  });
}

async function uploadFormImage(target, event) {
  const file = event?.target?.files?.[0];
  if (!file) return;
  uploadState[target] = "图片处理中";
  try {
    const uploadFile = await optimizeUploadImage(file, target);
    uploadState[target] = `上传中 · ${formatUploadSize(uploadFile.size)}`;
    const folder = target === "catalog"
      ? state.collection
      : target === "category"
        ? "product_categories"
        : target === "room"
          ? "rooms"
          : "content";
    const result = await cloudApp.uploadFile({
      cloudPath: `admin/${folder}/${Date.now()}-${sanitizeFileName(uploadFile.name)}`,
      filePath: uploadFile
    });
    const fileId = result.fileID || result.fileId || "";
    if (!fileId) throw new Error("上传成功但未返回文件 ID");
    if (target === "catalog") {
      // 多图：追加到 images 数组，第一张保持为主图/缩略图
      const list = Array.isArray(forms.catalog.images) ? forms.catalog.images.slice() : [];
      if (!list.includes(fileId)) list.push(fileId);
      forms.catalog.images = list;
      forms.catalog.image = list[0] || "";
      forms.catalog.thumb = list[0] || "";
    }
    if (target === "content") forms.content.image = fileId;
    if (target === "category") categoryForm.image = fileId;
    if (target === "room") {
      state.roomForm.image = fileId;
      if (!String(state.roomForm.thumb || "").trim()) {
        state.roomForm.thumb = fileId;
      }
    }
    const optimizedNote = uploadFile.size < file.size
      ? `（${formatUploadSize(file.size)} → ${formatUploadSize(uploadFile.size)}）`
      : "";
    uploadState[target] = `已上传：${uploadFile.name}${optimizedNote}`;
    showToast("图片已优化并上传到云存储");
  } catch (error) {
    uploadState[target] = error.message || "图片上传失败";
    showToast(uploadState[target]);
  } finally {
    if (event?.target) event.target.value = "";
  }
}

const catalogImageInput = ref(null);
const catalogImageDragOver = ref(false);
const catalogImagePreview = computed(() => displayImage(forms.catalog.image));
const catalogImages = computed(() => {
  const list = Array.isArray(forms.catalog.images) ? forms.catalog.images : [];
  return list.length ? list : (forms.catalog.image ? [forms.catalog.image] : []);
});

function removeCatalogImage(index) {
  const list = Array.isArray(forms.catalog.images) ? forms.catalog.images.slice() : [];
  if (index < 0 || index >= list.length) return;
  list.splice(index, 1);
  forms.catalog.images = list;
  forms.catalog.image = list[0] || "";
  forms.catalog.thumb = list[0] || "";
}

function moveCatalogImage(index, dir) {
  const list = Array.isArray(forms.catalog.images) ? forms.catalog.images.slice() : [];
  const target = index + dir;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return;
  const [item] = list.splice(index, 1);
  list.splice(target, 0, item);
  forms.catalog.images = list;
  forms.catalog.image = list[0] || "";
  forms.catalog.thumb = list[0] || "";
}

function catalogImageUrl(fileId) {
  return displayImage(fileId);
}

function triggerCatalogImagePick() {
  catalogImageInput.value?.click();
}

function onCatalogImageDrop(event) {
  catalogImageDragOver.value = false;
  const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
  if (!file || !String(file.type || "").startsWith("image/")) {
    showToast("请拖入图片文件");
    return;
  }
  uploadFormImage("catalog", { target: { files: [file], value: "" } });
}

function initCloud() {
  if (!window.cloudbase) throw new Error("CloudBase Web SDK 加载失败");
  const options = {
    env: CONFIG.envId,
    region: CONFIG.region,
    auth: { detectSessionInUrl: true }
  };
  if (CONFIG.accessKey && CONFIG.accessKey.indexOf("...") < 0) {
    options.accessKey = CONFIG.accessKey;
  }
  cloudApp = window.cloudbase.init(options);
  cloudAuth = normalizeAuth(cloudApp);
}

async function signIn() {
  state.loginError = "";
  state.loading = "登录中";
  try {
    const username = loginForm.username.trim();
    const password = loginForm.password;
    let result;
    if (cloudAuth.signInWithPassword) {
      result = await cloudAuth.signInWithPassword({ username, password });
    } else if (cloudAuth.signIn) {
      result = await cloudAuth.signIn({ username, password });
    } else if (cloudAuth.signInWithUsernameAndPassword) {
      result = await cloudAuth.signInWithUsernameAndPassword(username, password);
    } else {
      throw new Error("当前 SDK 不支持用户名密码登录");
    }
    setCurrentUser(normalizeSessionUser(result?.data?.user || result?.user || result, username));
    await enterDashboard();
  } catch (error) {
    state.loginError = error.message || "登录失败";
  } finally {
    state.loading = "";
  }
}

/** Normalize CloudBase Auth user shapes (v1 flat vs v2 session user_metadata). */
function normalizeSessionUser(user, fallbackUsername = "") {
  if (!user || typeof user !== "object") {
    return fallbackUsername ? { username: fallbackUsername } : null;
  }
  const meta = user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
  return {
    ...user,
    uid: user.uid || user.id || meta.uid || "",
    username: user.username || user.name || meta.username || fallbackUsername || "",
    email: user.email || meta.email || "",
    nickName: user.nickName || user.nickname || meta.nickName || meta.name || ""
  };
}

async function getSessionUser() {
  if (!cloudAuth) return null;
  if (cloudAuth.getSession) {
    const result = await cloudAuth.getSession();
    return normalizeSessionUser(result?.data?.session?.user || null);
  }
  if (cloudAuth.getLoginState) {
    const result = await cloudAuth.getLoginState();
    return normalizeSessionUser(result?.user || null);
  }
  return null;
}

function refreshBroadcastVoices() {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  broadcastVoices = window.speechSynthesis.getVoices() || [];
}

function preferredBroadcastVoice() {
  return broadcastVoices.find((voice) => /^zh[-_]?CN$/i.test(voice.lang || ""))
    || broadcastVoices.find((voice) => /^zh/i.test(voice.lang || ""))
    || broadcastVoices.find((voice) => /mandarin|chinese|普通话|中文/i.test(voice.name || ""))
    || null;
}

function prepareBroadcastAudio() {
  if (typeof window === "undefined") return false;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!broadcastAudioContext && AudioContextClass) {
    try {
      broadcastAudioContext = new AudioContextClass();
    } catch (error) {
      broadcastAudioContext = null;
    }
  }
  if (broadcastAudioContext?.state === "suspended") {
    broadcastAudioContext.resume().catch(() => {});
  }
  if (window.speechSynthesis?.paused) {
    window.speechSynthesis.resume();
  }
  refreshBroadcastVoices();
  return Boolean(broadcastAudioContext || orderBroadcast.speechSupported);
}

function playBroadcastChime() {
  const context = broadcastAudioContext;
  if (!context || context.state === "closed") return false;
  try {
    const startAt = context.currentTime + 0.01;
    [
      { frequency: 783.99, delay: 0 },
      { frequency: 1046.5, delay: 0.16 }
    ].forEach(({ frequency, delay }) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const noteAt = startAt + delay;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, noteAt);
      gain.gain.setValueAtTime(0.0001, noteAt);
      gain.gain.exponentialRampToValueAtTime(0.16, noteAt + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteAt + 0.24);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(noteAt);
      oscillator.stop(noteAt + 0.26);
    });
    return true;
  } catch (error) {
    return false;
  }
}

function syncBroadcastQueueCount() {
  orderBroadcast.queueCount = speechQueue.length + (speechActive ? 1 : 0);
}

function processBroadcastSpeechQueue() {
  if (speechActive || speechQueue.length === 0 || typeof window === "undefined") return;
  const item = speechQueue.shift();
  if (item.kind === "order" && !orderBroadcast.enabled) {
    syncBroadcastQueueCount();
    processBroadcastSpeechQueue();
    return;
  }

  speechActive = true;
  syncBroadcastQueueCount();
  const runId = speechRunId;
  let settled = false;
  const finish = (errorMessage = "") => {
    if (settled || runId !== speechRunId) return;
    settled = true;
    if (speechTimer) {
      window.clearTimeout(speechTimer);
      speechTimer = null;
    }
    speechActive = false;
    if (errorMessage) {
      orderBroadcast.audioMessage = errorMessage;
    }
    syncBroadcastQueueCount();
    window.setTimeout(processBroadcastSpeechQueue, 120);
  };

  playBroadcastChime();
  if (!orderBroadcast.speechSupported) {
    speechTimer = window.setTimeout(() => finish(), 700);
    return;
  }

  const utterance = new window.SpeechSynthesisUtterance(item.text);
  const voice = preferredBroadcastVoice();
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang || "zh-CN";
  utterance.rate = 0.88;
  utterance.pitch = 1;
  utterance.volume = 1;
  utterance.onend = () => finish();
  utterance.onerror = (event) => {
    const code = event?.error || "unknown";
    if (code === "canceled" || code === "interrupted") {
      finish();
      return;
    }
    finish(`语音播放失败（${code}），请保持媒体音量开启后重新测试。`);
  };
  speechTimer = window.setTimeout(() => {
    window.speechSynthesis.cancel();
    finish("语音播放等待超时，请重新点击测试声音。");
  }, 15000);
  window.speechSynthesis.speak(utterance);
}

function enqueueBroadcastSpeech(text, kind = "order") {
  speechQueue.push({ text, kind });
  syncBroadcastQueueCount();
  processBroadcastSpeechQueue();
}

function orderAlertKey(alert = {}) {
  return `${alert.kind || "order"}:${alert.id || alert.orderNo || "order"}:${alert.eventAt || alert.paidAt || "paid"}`;
}

function rememberOrderAlert(alert) {
  const key = orderAlertKey(alert);
  seenOrderAlertKeys.add(key);
  while (seenOrderAlertKeys.size > ORDER_ALERT_SEEN_LIMIT) {
    const oldestKey = seenOrderAlertKeys.values().next().value;
    seenOrderAlertKeys.delete(oldestKey);
  }
}

/** 店内短语音：尽量简短，TTS 更稳、更好懂 */
function orderAlertSpeech(alert = {}) {
  const tableNo = String(alert.tableNo || "").trim();
  if (alert.kind === "recharge") {
    return "会员充值";
  }
  if (alert.kind === "order_paid") {
    return tableNo ? `订单已支付，桌号${tableNo}` : "订单已支付";
  }
  return tableNo ? `新订单，桌号${tableNo}` : "新订单";
}

async function pollPaidOrderAlerts({ baseline = false } = {}) {
  if (orderBroadcast.polling || (!baseline && !orderBroadcast.enabled)) return;
  const sessionId = broadcastSessionId;
  orderBroadcast.polling = true;
  try {
    let result;
    try {
      result = await callFunction("manageOperations", { action: "listStoreVoiceAlerts" });
    } catch (error) {
      result = await callFunction("manageOperations", { action: "listPaidOrderAlerts" });
    }
    if (sessionId !== broadcastSessionId) return;
    const alerts = (Array.isArray(result.alerts) ? result.alerts : [])
      .filter((alert) => alert && (alert.eventAt || alert.paidAt))
      .map((alert) => Object.assign({}, alert, {
        kind: alert.kind || "order_paid",
        eventAt: alert.eventAt || alert.paidAt
      }))
      .sort((left, right) => new Date(left.eventAt).getTime() - new Date(right.eventAt).getTime());

    if (baseline) {
      seenOrderAlertKeys.clear();
      alerts.forEach(rememberOrderAlert);
    } else {
      alerts.filter((alert) => !seenOrderAlertKeys.has(orderAlertKey(alert))).forEach((alert) => {
        rememberOrderAlert(alert);
        orderBroadcast.lastAlertAt = alert.eventAt || alert.paidAt;
        orderBroadcast.lastOrderNo = alert.orderNo || alert.id || "新订单";
        enqueueBroadcastSpeech(orderAlertSpeech(alert), "order");
      });
    }

    orderBroadcast.lastCheckedAt = result.serverTime || new Date().toISOString();
    orderBroadcast.error = "";
  } catch (error) {
    if (sessionId === broadcastSessionId) {
      orderBroadcast.error = error.message || "新订单检查失败";
    }
    throw error;
  } finally {
    if (sessionId === broadcastSessionId) orderBroadcast.polling = false;
  }
}

function clearOrderBroadcastTimer() {
  if (!orderBroadcastTimer || typeof window === "undefined") return;
  window.clearTimeout(orderBroadcastTimer);
  orderBroadcastTimer = null;
}

function scheduleOrderBroadcastPoll() {
  clearOrderBroadcastTimer();
  if (!orderBroadcast.enabled || !orderBroadcast.visible || typeof window === "undefined") return;
  orderBroadcastTimer = window.setTimeout(async () => {
    try {
      await pollPaidOrderAlerts();
    } catch (error) {
      // The next scheduled check retries automatically and the status bar shows this error.
    } finally {
      scheduleOrderBroadcastPoll();
    }
  }, ORDER_ALERT_POLL_MS);
}

async function acquireOrderBroadcastWakeLock() {
  orderBroadcast.wakeMessage = "";
  if (!orderBroadcast.wakeLockSupported) {
    orderBroadcast.wakeMessage = "当前浏览器不支持自动常亮，请在系统设置中关闭自动锁屏并保持本页在前台。";
    return;
  }
  if (!orderBroadcast.enabled || !orderBroadcast.visible || wakeLockSentinel) return;
  try {
    const sentinel = await navigator.wakeLock.request("screen");
    wakeLockSentinel = sentinel;
    orderBroadcast.wakeLockActive = true;
    sentinel.addEventListener("release", () => {
      if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
      orderBroadcast.wakeLockActive = false;
    });
  } catch (error) {
    orderBroadcast.wakeLockActive = false;
    orderBroadcast.wakeMessage = `无法自动常亮：${error.message || "请检查浏览器与系统设置"}。`;
  }
}

async function releaseOrderBroadcastWakeLock() {
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  orderBroadcast.wakeLockActive = false;
  if (!sentinel) return;
  try {
    await sentinel.release();
  } catch (error) {
    // A lock may already have been released automatically when the page was hidden.
  }
}

async function startOrderBroadcast() {
  if (orderBroadcast.enabled || orderBroadcast.starting) return;
  if (!hasPermission("order.read")) {
    showToast("当前角色无权读取订单提醒");
    return;
  }
  orderBroadcast.starting = true;
  orderBroadcast.error = "";
  orderBroadcast.audioMessage = "";
  orderBroadcast.wakeMessage = "";
  const sessionId = ++broadcastSessionId;

  if (!prepareBroadcastAudio()) {
    orderBroadcast.starting = false;
    orderBroadcast.audioMessage = "当前浏览器不支持网页声音播放，请改用新版 Chrome。";
    showToast(orderBroadcast.audioMessage);
    return;
  }
  playBroadcastChime();

  try {
    await pollPaidOrderAlerts({ baseline: true });
    if (sessionId !== broadcastSessionId) return;
    orderBroadcast.enabled = true;
    orderBroadcast.starting = false;
    await acquireOrderBroadcastWakeLock();
    enqueueBroadcastSpeech("播报已开启", "test");
    scheduleOrderBroadcastPoll();
    showToast("店内播报已开启：新订单 / 已支付 / 充值");
  } catch (error) {
    if (sessionId !== broadcastSessionId) return;
    orderBroadcast.enabled = false;
    orderBroadcast.starting = false;
    showToast(`播报开启失败：${error.message || "无法读取订单"}`);
  }
}

async function stopOrderBroadcast({ silent = false } = {}) {
  const wasActive = orderBroadcast.enabled || orderBroadcast.starting;
  broadcastSessionId += 1;
  orderBroadcast.enabled = false;
  orderBroadcast.starting = false;
  orderBroadcast.polling = false;
  orderBroadcast.error = "";
  orderBroadcast.audioMessage = "";
  orderBroadcast.wakeMessage = "";
  clearOrderBroadcastTimer();
  speechRunId += 1;
  speechQueue = [];
  speechActive = false;
  if (speechTimer && typeof window !== "undefined") {
    window.clearTimeout(speechTimer);
    speechTimer = null;
  }
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  syncBroadcastQueueCount();
  await releaseOrderBroadcastWakeLock();
  if (wasActive && !silent) showToast("店内播报已停止");
}

async function toggleOrderBroadcast() {
  if (orderBroadcast.enabled || orderBroadcast.starting) {
    await stopOrderBroadcast();
    return;
  }
  await startOrderBroadcast();
}

function testOrderBroadcastSound() {
  orderBroadcast.audioMessage = "";
  if (!prepareBroadcastAudio()) {
    orderBroadcast.audioMessage = "当前浏览器不支持网页声音播放，请改用新版 Chrome。";
    showToast(orderBroadcast.audioMessage);
    return;
  }
  enqueueBroadcastSpeech("新订单", "test");
  window.setTimeout(() => {
    if (orderBroadcast.enabled || true) {
      enqueueBroadcastSpeech("订单已支付", "test");
    }
  }, 900);
  window.setTimeout(() => {
    enqueueBroadcastSpeech("会员充值", "test");
  }, 1800);
  showToast(orderBroadcast.speechSupported ? "已播放：新订单 / 已支付 / 充值" : "浏览器无语音合成，已播放提示音");
}

async function handleOrderBroadcastVisibilityChange() {
  orderBroadcast.visible = !document.hidden;
  clearOrderBroadcastTimer();
  if (!orderBroadcast.enabled || !orderBroadcast.visible) return;
  await acquireOrderBroadcastWakeLock();
  try {
    await pollPaidOrderAlerts();
  } catch (error) {
    // The status bar exposes the error and the normal retry loop continues.
  }
  scheduleOrderBroadcastPoll();
}

function setupOrderBroadcastRuntime() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  orderBroadcast.visible = !document.hidden;
  orderBroadcast.wakeLockSupported = "wakeLock" in navigator;
  orderBroadcast.speechSupported = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  refreshBroadcastVoices();
  const synthesis = window.speechSynthesis;
  if (synthesis?.addEventListener) synthesis.addEventListener("voiceschanged", refreshBroadcastVoices);
  document.addEventListener("visibilitychange", handleOrderBroadcastVisibilityChange);
  cleanupOrderBroadcastRuntime = () => {
    if (synthesis?.removeEventListener) synthesis.removeEventListener("voiceschanged", refreshBroadcastVoices);
    document.removeEventListener("visibilitychange", handleOrderBroadcastVisibilityChange);
  };
}

async function logout() {
  await stopOrderBroadcast({ silent: true });
  try {
    if (cloudAuth?.signOut) await cloudAuth.signOut();
  } finally {
    state.user = null;
    state.view = "login";
  }
}

async function callFunction(name, data = {}) {
  const response = await cloudApp.callFunction({ name, data });
  const result = response?.result || response || {};
  if (result.ok === false) throw new Error(result.message || "云函数调用失败");
  return result;
}

async function enterDashboard() {
  state.view = "dashboard";
  await loadAdminProfile();
  if (accessBlocked.value) {
    state.summary = [];
    state.moduleError = "";
    return;
  }
  if (!canAccessTab(state.activeTab)) {
    const firstGroup = visibleNavGroups.value[0];
    state.activeTab = firstGroup?.items?.[0]?.key || "dashboard";
  }
  await loadActiveTab();
  if (state.activeTab !== "dashboard") await refreshSummary();
  const quickOrderNo = quickShip.pendingOrderNo || readQuickShipParam();
  if (quickOrderNo && canAccessTab("orders")) {
    await openQuickShipModal(quickOrderNo);
  }
}

function closeNav() {
  state.navOpen = false;
}

function toggleNav() {
  state.navOpen = !state.navOpen;
}

async function switchTab(tab) {
  if (!canAccessTab(tab)) {
    showToast("当前角色无权访问该模块");
    return;
  }
  state.activeTab = tab;
  closeNav();
  // 离开商品中心时清空列表态，避免切回瞬间残留旧集合数据
  if (tab !== "catalog") {
    state.catalogItems = [];
    state.selectedCatalogId = "";
    state.selectedCatalogIds = [];
    state.giftBoxEditorOpen = false;
  }
  await loadActiveTab();
}

async function refreshSummary() {
  try {
    const result = await callFunction("manageOperations", { action: "getSummary" });
    const s = result.summary || {};
    state.summary = [
      { label: "待确认订单", value: s.pendingConfirm || 0, meta: "订单", tone: "sand", icon: ClipboardList, delta: "免支付待确认" },
      { label: "待支付", value: s.pendingPay || 0, meta: "订单", tone: "sand", icon: CircleDollarSign, delta: "当前待处理" },
      { label: "待发货", value: s.toShip || 0, meta: "履约", tone: "green", icon: Package, delta: "待进入履约" },
      { label: "待自提", value: s.toPickup || 0, meta: "门店", tone: "moss", icon: CalendarDays, delta: "待门店核销" },
      { label: "待支付预约", value: s.pendingReservations || 0, meta: "茶室", tone: "ink", icon: CalendarCheck, delta: "限时待付" },
      { label: "待处理报名", value: s.pendingSignups || 0, meta: "活动", tone: "gold", icon: UserPlus, delta: "需要跟进" }
    ];
  } catch (error) {
    state.summary = [];
  }
}

function currentMonthKey() {
  return localDateKey().slice(0, 7);
}

function shiftMonthKey(monthKey, deltaMonths) {
  const [y, m] = String(monthKey || currentMonthKey()).split("-").map(Number);
  const d = new Date(y, (m || 1) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthDateRange(monthKey) {
  const mk = String(monthKey || currentMonthKey());
  const [y, m] = mk.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    startDate: `${y}-${String(m).padStart(2, "0")}-01`,
    endDate: `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`
  };
}

function shiftDateKey(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr || localDateKey()).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

const initialCurrentMonthRange = monthDateRange(currentMonthKey());

const financeState = reactive({
  subTab: "overview",
  overviewMonth: currentMonthKey(),
  overviewReport: null,
  memberStartDate: initialCurrentMonthRange.startDate,
  memberEndDate: initialCurrentMonthRange.endDate,
  memberKeyword: "",
  memberExpanded: {},
  memberReport: null,
  cashbookStartDate: initialCurrentMonthRange.startDate,
  cashbookEndDate: initialCurrentMonthRange.endDate,
  cashbookDateField: "settlement",
  cashbookOpeningBalance: "0",
  cashbookOpeningSource: "zero",
  cashbookOpeningSaving: false,
  syncingBills: false,
  cashbookKeyword: "",
  cashbookFilter: "all",
  cashbookReport: null,
  ledgerMemberId: "",
  ledgerMemberLabel: "",
  ledgerType: "all",
  ledgerKeyword: "",
  ledgerStartDate: "",
  ledgerEndDate: "",
  ledgerEntries: [],
  ledgerSummary: { count: 0, totalCreditYuan: 0, totalDebitYuan: 0, netYuan: 0 },
  ledgerPage: { page: 1, pageSize: 30, total: 0, pageCount: 1 },
  exporting: false
});

const billReconcileModal = reactive({
  open: false,
  applying: false,
  fileName: "",
  error: "",
  result: null
});

const financeOverrideModal = reactive({
  open: false,
  saving: false,
  kind: "cashbook",
  sourceType: "",
  key: "",
  title: "",
  hint: "",
  autoIncomeHint: "",
  autoExpenseHint: "",
  autoFeeHint: "",
  settlementDate: "",
  settlementMonth: "",
  summary: "",
  incomeYuan: "",
  expenseYuan: "",
  feeYuan: "",
  teaCostYuan: "",
  boxCostYuan: "",
  invoiceStatus: "",
  remark: "",
  productSummary: ""
});

function financeMonthTitle(monthKey) {
  const parts = String(monthKey || "").split("-");
  return parts.length === 2 ? `${parts[0]}年${Number(parts[1])}月` : monthKey;
}

function financeNumText(val) {
  if (val === undefined || val === null || val === "") return "";
  const n = Number(val);
  if (!Number.isFinite(n)) return "";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
}

function memberFinanceRowKey(member) {
  return member?.memberId || member?.openid || String(member?.memberNo || "");
}

function toggleMemberFinanceDetail(member) {
  const key = memberFinanceRowKey(member);
  if (!key) return;
  financeState.memberExpanded[key] = !financeState.memberExpanded[key];
}

function isMemberFinanceExpanded(member) {
  return Boolean(financeState.memberExpanded[memberFinanceRowKey(member)]);
}

const filteredFinanceMembers = computed(() => {
  const report = financeState.memberReport;
  if (!report || !Array.isArray(report.members)) return [];
  const kw = String(financeState.memberKeyword || "").trim().toLowerCase();
  const months = report.months || [];
  const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  return report.members
    .filter((member) => {
      if (!kw) return true;
      const base = `${member.memberNo} ${member.name} ${member.phone} ${member.cardNo}`.toLowerCase();
      if (base.includes(kw)) return true;
      return months.some((m) => {
        const md = member.months && member.months[m];
        if (!md) return false;
        return (md.consumptions || []).some((c) => String(c.productSummary || "").toLowerCase().includes(kw));
      });
    })
    .map((member) => {
      let rechargePrincipal = 0;
      let actualCredit = 0;
      let consumptionTotal = 0;
      let teaCostTotal = 0;
      let boxCostTotal = 0;
      let missingCostCount = 0;
      let diffCount = 0;
      let diffMax = 0;
      const recharges = [];
      const consumptions = [];
      let endBalance = null;
      months.forEach((m) => {
        const md = member.months && member.months[m];
        if (!md) return;
        (md.recharges || []).forEach((rc) => {
          rechargePrincipal = round2(rechargePrincipal + (Number(rc.rechargePrincipal) || 0));
          actualCredit = round2(actualCredit + (Number(rc.actualCredit) || 0));
          recharges.push({ ...rc, month: m });
        });
        (md.consumptions || []).forEach((cs) => {
          consumptionTotal = round2(consumptionTotal + (Number(cs.amount) || 0));
          if (cs.teaCostYuan !== null && cs.teaCostYuan !== undefined) {
            teaCostTotal = round2(teaCostTotal + (Number(cs.teaCostYuan) || 0));
          }
          if (cs.boxCostYuan !== null && cs.boxCostYuan !== undefined) {
            boxCostTotal = round2(boxCostTotal + (Number(cs.boxCostYuan) || 0));
          }
          if (cs.costSource === "missing") missingCostCount += 1;
          consumptions.push({ ...cs, month: m });
        });
        if (md.endBalance) endBalance = md.endBalance;
        if (Math.abs(Number(md.reconciliationDiff) || 0) >= 0.01) {
          diffCount += 1;
          diffMax = Number(md.reconciliationDiff);
        }
      });
      return {
        member,
        rechargePrincipal,
        actualCredit,
        consumptionTotal,
        teaCostTotal,
        boxCostTotal,
        missingCostCount,
        diffCount,
        diffMax,
        recharges,
        consumptions,
        endBalance,
        hasActivity: recharges.length > 0 || consumptions.length > 0
      };
    });
});

/** 筛选关键词生效时同步重算合计、KPI 与导出数据，保证“所见即所算、所见即所导” */
const displayedMemberFinanceReport = computed(() => {
  const report = financeState.memberReport;
  if (!report) return null;
  const kw = String(financeState.memberKeyword || "").trim();
  if (!kw) return report;

  const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const months = report.months || [];
  const members = filteredFinanceMembers.value.map((entry) => entry.member);
  const monthTotals = {};
  months.forEach((m) => {
    monthTotals[m] = {
      month: m,
      rechargePrincipal: 0,
      actualCredit: 0,
      consumptionTotal: 0,
      teaCostTotal: 0,
      boxCostTotal: 0,
      endBalanceTotal: 0,
      endPrincipalTotal: 0,
      endBonusTotal: 0,
      missingCostCount: 0,
      reconciliationDiffCount: 0,
      reconciliationDiffTotal: 0
    };
  });

  members.forEach((member) => {
    months.forEach((m) => {
      const md = member.months && member.months[m];
      if (!md) return;
      (md.recharges || []).forEach((rc) => {
        monthTotals[m].rechargePrincipal = round2(monthTotals[m].rechargePrincipal + (Number(rc.rechargePrincipal) || 0));
        monthTotals[m].actualCredit = round2(monthTotals[m].actualCredit + (Number(rc.actualCredit) || 0));
      });
      (md.consumptions || []).forEach((cs) => {
        monthTotals[m].consumptionTotal = round2(monthTotals[m].consumptionTotal + (Number(cs.amount) || 0));
        if (cs.teaCostYuan !== null && cs.teaCostYuan !== undefined) {
          monthTotals[m].teaCostTotal = round2(monthTotals[m].teaCostTotal + (Number(cs.teaCostYuan) || 0));
        }
        if (cs.boxCostYuan !== null && cs.boxCostYuan !== undefined) {
          monthTotals[m].boxCostTotal = round2(monthTotals[m].boxCostTotal + (Number(cs.boxCostYuan) || 0));
        }
        if (cs.costSource === "missing") monthTotals[m].missingCostCount += 1;
      });
      if (md.endBalance) {
        monthTotals[m].endBalanceTotal = round2(monthTotals[m].endBalanceTotal + (Number(md.endBalance.balance) || 0));
        monthTotals[m].endPrincipalTotal = round2(monthTotals[m].endPrincipalTotal + (Number(md.endBalance.principalBalance) || 0));
        monthTotals[m].endBonusTotal = round2(monthTotals[m].endBonusTotal + (Number(md.endBalance.bonusBalance) || 0));
      }
      if (Math.abs(Number(md.reconciliationDiff) || 0) >= 0.01) {
        monthTotals[m].reconciliationDiffCount += 1;
        monthTotals[m].reconciliationDiffTotal = round2(
          monthTotals[m].reconciliationDiffTotal + Math.abs(Number(md.reconciliationDiff) || 0)
        );
      }
    });
  });

  const lastMonth = months[months.length - 1];
  const lastTotals = monthTotals[lastMonth] || {};
  return {
    ...report,
    members,
    monthTotals,
    summary: {
      memberCount: members.length,
      totalRechargePrincipal: round2(months.reduce((s, m) => s + monthTotals[m].rechargePrincipal, 0)),
      totalActualCredit: round2(months.reduce((s, m) => s + monthTotals[m].actualCredit, 0)),
      totalConsumption: round2(months.reduce((s, m) => s + monthTotals[m].consumptionTotal, 0)),
      totalTeaCost: round2(months.reduce((s, m) => s + monthTotals[m].teaCostTotal, 0)),
      totalBoxCost: round2(months.reduce((s, m) => s + monthTotals[m].boxCostTotal, 0)),
      endingBalance: round2(lastTotals.endBalanceTotal || 0),
      endingPrincipalBalance: round2(lastTotals.endPrincipalTotal || 0),
      endingBonusBalance: round2(lastTotals.endBonusTotal || 0),
      missingCostCount: months.reduce((s, m) => s + monthTotals[m].missingCostCount, 0),
      reconciliationDiffCount: months.reduce((s, m) => s + monthTotals[m].reconciliationDiffCount, 0),
      reconciliationDiffTotal: round2(months.reduce((s, m) => s + monthTotals[m].reconciliationDiffTotal, 0))
    }
  };
});

const filteredCashbookRows = computed(() => {
  const report = financeState.cashbookReport;
  if (!report || !Array.isArray(report.rows)) return [];
  const filter = financeState.cashbookFilter || "all";
  const kw = String(financeState.cashbookKeyword || "").trim().toLowerCase();
  return report.rows.filter((row) => {
    if (filter === "recharge" && row.sourceType !== "recharge") return false;
    if (filter === "order" && row.sourceType !== "order") return false;
    if (filter === "reservation_signup" && !["reservation", "signup"].includes(row.sourceType)) return false;
    if (filter === "refund" && row.sourceType !== "refund") return false;
    if (filter === "frozen" && !row.isPotentialFrozen) return false;
    if (filter === "missing_cost" && row.costSource !== "missing") return false;
    if (kw) {
      const hay = [
        row.orderNo,
        row.transactionId,
        row.customerName,
        row.customerPhone,
        row.summary,
        row.productSummary,
        row.bizLabel,
        row.remark
      ].join(" ").toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
});

async function loadFinanceOverview() {
  await withLoading("生成月度总账勾稽", async () => {
    const result = await callFunction("manageOperations", {
      action: "getFinanceOverview",
      month: financeState.overviewMonth
    });
    financeState.overviewReport = result.overview || null;
  });
}

async function loadMemberFinanceReport() {
  await withLoading("生成会员信息表", async () => {
    const result = await callFunction("manageOperations", {
      action: "getMemberFinanceReport",
      startDate: financeState.memberStartDate,
      endDate: financeState.memberEndDate
    });
    financeState.memberReport = result.report || null;
  });
}

async function loadWechatCashbookReport(options = {}) {
  const useStoredOpening = options.useStoredOpening !== false;
  await withLoading("生成微信小程序出纳日记账", async () => {
    const payload = {
      action: "getWechatCashbookReport",
      startDate: financeState.cashbookStartDate,
      endDate: financeState.cashbookEndDate,
      dateField: financeState.cashbookDateField,
      useStoredOpening
    };
    if (!useStoredOpening) {
      payload.openingBalanceYuan = Number(financeState.cashbookOpeningBalance) || 0;
    }
    const result = await callFunction("manageOperations", payload);
    financeState.cashbookReport = result.report || null;
    if (result.report) {
      financeState.cashbookOpeningBalance = String(result.report.openingBalanceYuan ?? 0);
      financeState.cashbookOpeningSource = result.report.openingBalanceSource || "zero";
    }
  });
}

async function saveCashbookOpeningBalance() {
  const val = Number(financeState.cashbookOpeningBalance);
  if (!Number.isFinite(val)) {
    showToast("请输入有效的期初结存金额");
    return;
  }
  const monthKey = String(financeState.cashbookStartDate || "").slice(0, 7) || currentMonthKey();
  financeState.cashbookOpeningSaving = true;
  try {
    await callFunction("manageOperations", {
      action: "saveCashbookOpeningBalance",
      month: monthKey,
      openingBalanceYuan: val
    });
    showToast(`已保存 ${monthKey} 期初结存 ¥${money(val)}`);
    await loadWechatCashbookReport({ useStoredOpening: true });
  } catch (error) {
    showToast(error.message || "保存期初结存失败");
  } finally {
    financeState.cashbookOpeningSaving = false;
  }
}

async function loadWalletLedger(resetPage = false) {
  if (resetPage) financeState.ledgerPage.page = 1;
  await withLoading("读取会员余额全量流水", async () => {
    const result = await callFunction("manageOperations", {
      action: "listWalletLedger",
      memberId: financeState.ledgerMemberId,
      type: financeState.ledgerType,
      keyword: financeState.ledgerKeyword,
      startDate: financeState.ledgerStartDate,
      endDate: financeState.ledgerEndDate,
      page: financeState.ledgerPage.page,
      pageSize: financeState.ledgerPage.pageSize
    });
    financeState.ledgerEntries = result.entries || [];
    financeState.ledgerSummary = result.summary || { count: 0, totalCreditYuan: 0, totalDebitYuan: 0, netYuan: 0 };
    if (result.page) {
      Object.assign(financeState.ledgerPage, result.page);
    }
  });
}

async function changeLedgerPage(delta) {
  const next = Math.max(1, Math.min(financeState.ledgerPage.pageCount || 1, (financeState.ledgerPage.page || 1) + delta));
  if (next === financeState.ledgerPage.page) return;
  financeState.ledgerPage.page = next;
  await loadWalletLedger(false);
}

async function openMemberFullLedger(member) {
  if (!member) return;
  closeDrawer("customer");
  financeState.ledgerMemberId = member.memberId || "";
  financeState.ledgerMemberLabel = `${member.name || "会员"}${member.phone ? `（${member.phone}）` : ""}`;
  financeState.ledgerType = "all";
  financeState.ledgerKeyword = "";
  financeState.subTab = "ledger";
  state.activeTab = "finance";
  await loadWalletLedger(true);
}

async function clearLedgerMemberFilter() {
  financeState.ledgerMemberId = "";
  financeState.ledgerMemberLabel = "";
  await loadWalletLedger(true);
}

function openBillReconcileModal() {
  billReconcileModal.open = true;
  billReconcileModal.applying = false;
  billReconcileModal.fileName = "";
  billReconcileModal.error = "";
  billReconcileModal.result = null;
}

function closeBillReconcileModal() {
  billReconcileModal.open = false;
}

async function handleBillCsvFile(event) {
  const file = event?.target?.files?.[0];
  if (event?.target) event.target.value = "";
  if (!file) return;
  billReconcileModal.fileName = file.name;
  billReconcileModal.error = "";
  billReconcileModal.result = null;
  try {
    if (!financeState.cashbookReport) {
      await loadWechatCashbookReport({ useStoredOpening: true });
    }
    const text = await file.text();
    const parsed = parseWechatBillCsv(text);
    billReconcileModal.result = reconcileWechatBill(parsed, (financeState.cashbookReport && financeState.cashbookReport.rows) || []);
  } catch (error) {
    billReconcileModal.error = error.message || "微信账单 CSV 解析失败";
  }
}

async function applyBillReconcilePatches() {
  const patches = billReconcileModal.result?.patches || [];
  if (!patches.length) {
    showToast("没有需要回填的差异项");
    return;
  }
  billReconcileModal.applying = true;
  try {
    const res = await callFunction("manageOperations", {
      action: "batchSaveFinanceOverrides",
      source: billReconcileModal.result?.billType || "wechat_bill_import",
      items: patches
    });
    showToast(`已批量回填 ${res.savedCount || patches.length} 笔真实到账日与手续费`);
    billReconcileModal.open = false;
    await loadWechatCashbookReport({ useStoredOpening: true });
  } catch (error) {
    showToast(error.message || "批量回填失败");
  } finally {
    billReconcileModal.applying = false;
  }
}

async function syncWechatBillsRange() {
  if (financeState.syncingBills) return;
  const startRaw = financeState.subTab === "members" ? financeState.memberStartDate : financeState.cashbookStartDate;
  const endRaw = financeState.subTab === "members" ? financeState.memberEndDate : financeState.cashbookEndDate;
  const toYmd = (ms) => {
    const d = new Date(ms + 8 * 3600000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  };
  const yesterday = toYmd(Date.now() - 86400000);
  const oldest = toYmd(Date.now() - 89 * 86400000);
  const effectiveStart = startRaw && startRaw > oldest ? startRaw : oldest;
  const effectiveEnd = endRaw && endRaw < yesterday ? endRaw : yesterday;
  if (!effectiveStart || !effectiveEnd || effectiveStart > effectiveEnd) {
    showToast(`所选日期无已生成账单（微信仅提供 ${oldest} 至 ${yesterday} 的账单）`);
    return;
  }

  const allDates = [];
  const startMs = Date.parse(`${effectiveStart}T00:00:00Z`);
  const endMs = Date.parse(`${effectiveEnd}T00:00:00Z`);
  for (let cur = startMs; cur <= endMs && allDates.length < 90; cur += 86400000) {
    const d = new Date(cur);
    allDates.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`);
  }
  const chunks = [];
  for (let i = 0; i < allDates.length; i += 10) {
    chunks.push(allDates.slice(i, i + 10));
  }

  financeState.syncingBills = true;
  let totalSynced = 0;
  let totalMatched = 0;
  let totalUpdated = 0;
  const errList = [];
  try {
    for (const dates of chunks) {
      const res = await callFunction("manageOperations", {
        action: "syncWechatBills",
        dates,
        maxDays: dates.length,
        skipSynced: false,
        includeTradeBill: true
      });
      totalSynced += (res.syncedDates || []).length;
      totalMatched += Number(res.matchedCount) || 0;
      totalUpdated += Number(res.updatedCount) || 0;
      if (Array.isArray(res.errors) && res.errors.length) {
        errList.push(...res.errors);
      }
    }
    if (financeState.subTab === "members") {
      await loadMemberFinanceReport();
    } else {
      await loadWechatCashbookReport({ useStoredOpening: true });
    }
    const baseMsg = `已同步 ${totalSynced} 天微信账单，匹配 ${totalMatched} 笔、更新 ${totalUpdated} 笔真实到账日/手续费`;
    showToast(errList.length ? `${baseMsg}（${errList.length} 项提示）` : baseMsg);
  } catch (error) {
    showToast(error.message || "同步微信账单失败");
  } finally {
    financeState.syncingBills = false;
  }
}

async function jumpToMemberDiff(diffItem) {
  if (!diffItem) return;
  const range = monthDateRange(diffItem.month || financeState.overviewMonth);
  financeState.subTab = "members";
  financeState.memberStartDate = range.startDate;
  financeState.memberEndDate = range.endDate;
  financeState.memberKeyword = diffItem.phone || diffItem.name || "";
  await loadMemberFinanceReport();
}

async function jumpToCashbookFilter(filterKey, monthKey) {
  financeState.subTab = "cashbook";
  if (monthKey) {
    const range = monthDateRange(monthKey);
    financeState.cashbookStartDate = range.startDate;
    financeState.cashbookEndDate = range.endDate;
  }
  financeState.cashbookFilter = filterKey || "all";
  await loadWechatCashbookReport({ useStoredOpening: true });
}

async function loadFinance() {
  if (financeState.subTab === "overview") {
    await loadFinanceOverview();
  } else if (financeState.subTab === "cashbook") {
    await loadWechatCashbookReport({ useStoredOpening: true });
  } else if (financeState.subTab === "ledger") {
    await loadWalletLedger(false);
  } else {
    await loadMemberFinanceReport();
  }
}

async function switchFinanceSubTab(tab) {
  if (!["overview", "members", "cashbook", "ledger"].includes(tab) || financeState.subTab === tab) return;
  financeState.subTab = tab;
  await loadFinance();
}

async function applyMemberFinancePreset(preset) {
  const today = localDateKey();
  const curMonth = currentMonthKey();
  const avail = (financeState.memberReport && financeState.memberReport.availableMonths) || [];
  if (preset === "current") {
    const r = monthDateRange(curMonth);
    financeState.memberStartDate = r.startDate;
    financeState.memberEndDate = r.endDate;
  } else if (preset === "prev") {
    const r = monthDateRange(shiftMonthKey(curMonth, -1));
    financeState.memberStartDate = r.startDate;
    financeState.memberEndDate = r.endDate;
  } else if (preset === "last30") {
    financeState.memberStartDate = shiftDateKey(today, -29);
    financeState.memberEndDate = today;
  } else if (preset === "all") {
    const firstMonth = avail.length ? avail[0] : `${curMonth.slice(0, 4)}-01`;
    const lastMonth = avail.length ? avail[avail.length - 1] : curMonth;
    financeState.memberStartDate = monthDateRange(firstMonth).startDate;
    financeState.memberEndDate = monthDateRange(lastMonth).endDate;
  }
  await loadMemberFinanceReport();
}

async function applyCashbookDatePreset(preset) {
  const today = localDateKey();
  const curMonth = currentMonthKey();
  if (preset === "current") {
    const r = monthDateRange(curMonth);
    financeState.cashbookStartDate = r.startDate;
    financeState.cashbookEndDate = r.endDate;
  } else if (preset === "prev") {
    const r = monthDateRange(shiftMonthKey(curMonth, -1));
    financeState.cashbookStartDate = r.startDate;
    financeState.cashbookEndDate = r.endDate;
  } else if (preset === "last30") {
    financeState.cashbookStartDate = shiftDateKey(today, -29);
    financeState.cashbookEndDate = today;
  } else if (preset === "last90") {
    financeState.cashbookStartDate = shiftDateKey(today, -89);
    financeState.cashbookEndDate = today;
  }
  await loadWechatCashbookReport({ useStoredOpening: true });
}

function openFinanceOverrideModal(kind, item, extra = {}) {
  if (!item || !item.overrideKey) return;
  const ov = item.rawOverride && typeof item.rawOverride === "object" ? item.rawOverride : null;
  const numStr = (val) => (val !== undefined && val !== null && val !== "" ? String(val) : "");
  Object.assign(financeOverrideModal, {
    open: true,
    saving: false,
    kind,
    sourceType: item.sourceType || "",
    key: item.overrideKey,
    title: extra.title || "财务数据补录 / 校准",
    hint: extra.hint || "",
    autoIncomeHint: item.incomeYuan !== undefined && item.incomeYuan !== null ? `留空自动算（当前 ¥${money(item.incomeYuan)}）` : "留空自动算",
    autoExpenseHint: item.expenseYuan !== undefined && item.expenseYuan !== null ? `留空自动算（当前 ¥${money(item.expenseYuan)}）` : "留空自动算",
    autoFeeHint: item.feeYuan !== undefined && item.feeYuan !== null ? `留空按费率算（当前 ¥${money(item.feeYuan)}）` : "留空按费率算",
    settlementDate: ov ? (ov.settlementDate || "") : (kind === "member_recharge" ? (item.settlementDate || "") : ""),
    settlementMonth: ov ? (ov.settlementMonth || "") : (item.settlementMonth || ""),
    summary: ov ? (ov.summary || "") : "",
    incomeYuan: ov ? numStr(ov.incomeYuan) : "",
    expenseYuan: ov ? numStr(ov.expenseYuan) : "",
    feeYuan: ov ? numStr(ov.feeYuan) : "",
    teaCostYuan: ov ? numStr(ov.teaCostYuan) : numStr(item.teaCostYuan),
    boxCostYuan: ov ? numStr(ov.boxCostYuan) : numStr(item.boxCostYuan),
    invoiceStatus: ov ? (ov.invoiceStatus || "") : (item.invoiceStatus || ""),
    remark: ov ? (ov.remark || "") : "",
    productSummary: ov ? (ov.productSummary || "") : (item.productSummary || "")
  });
}

function closeFinanceOverrideModal() {
  financeOverrideModal.open = false;
}

async function saveFinanceOverrideForm() {
  if (!financeOverrideModal.key) return;
  financeOverrideModal.saving = true;
  try {
    // 按弹窗类型只提交当前表单负责的字段，避免跨表覆盖已保存的其他校准值
    const payload = { key: financeOverrideModal.key };
    if (financeOverrideModal.kind === "member_recharge") {
      payload.settlementMonth = financeOverrideModal.settlementMonth;
      payload.settlementDate = financeOverrideModal.settlementDate;
    } else if (financeOverrideModal.kind === "member_consumption") {
      payload.productSummary = financeOverrideModal.productSummary;
      payload.teaCostYuan = financeOverrideModal.teaCostYuan === "" ? null : Number(financeOverrideModal.teaCostYuan);
      payload.boxCostYuan = financeOverrideModal.boxCostYuan === "" ? null : Number(financeOverrideModal.boxCostYuan);
    } else {
      payload.settlementDate = financeOverrideModal.settlementDate;
      payload.summary = financeOverrideModal.summary;
      if (financeOverrideModal.sourceType === "refund") {
        payload.expenseYuan = financeOverrideModal.expenseYuan === "" ? null : Number(financeOverrideModal.expenseYuan);
      } else {
        payload.incomeYuan = financeOverrideModal.incomeYuan === "" ? null : Number(financeOverrideModal.incomeYuan);
      }
      payload.feeYuan = financeOverrideModal.feeYuan === "" ? null : Number(financeOverrideModal.feeYuan);
      payload.teaCostYuan = financeOverrideModal.teaCostYuan === "" ? null : Number(financeOverrideModal.teaCostYuan);
      payload.boxCostYuan = financeOverrideModal.boxCostYuan === "" ? null : Number(financeOverrideModal.boxCostYuan);
      payload.invoiceStatus = financeOverrideModal.invoiceStatus;
      payload.remark = financeOverrideModal.remark;
      payload.productSummary = financeOverrideModal.productSummary;
    }
    await callFunction("manageOperations", {
      action: "saveFinanceOverride",
      data: payload
    });
    financeOverrideModal.open = false;
    showToast("财务校准已保存");
    await loadFinance();
  } catch (error) {
    showToast(error.message || "保存失败");
  } finally {
    financeOverrideModal.saving = false;
  }
}

async function exportCurrentFinanceXlsx() {
  financeState.exporting = true;
  try {
    if (financeState.subTab === "cashbook" || financeState.subTab === "overview") {
      if (financeState.subTab === "overview") {
        const range = monthDateRange(financeState.overviewMonth);
        financeState.cashbookStartDate = range.startDate;
        financeState.cashbookEndDate = range.endDate;
      }
      const needReloadCashbook =
        !financeState.cashbookReport ||
        financeState.cashbookReport.startDate !== financeState.cashbookStartDate ||
        financeState.cashbookReport.endDate !== financeState.cashbookEndDate;
      if (needReloadCashbook) {
        await loadWechatCashbookReport({ useStoredOpening: true });
      }
      const targetMonth = String(financeState.cashbookStartDate || "").slice(0, 7) || financeState.overviewMonth;
      const isSingleFullMonth =
        financeState.cashbookStartDate === monthDateRange(targetMonth).startDate &&
        financeState.cashbookEndDate === monthDateRange(targetMonth).endDate;
      let overviewForExport = null;
      if (isSingleFullMonth) {
        if (!financeState.overviewReport || financeState.overviewReport.month !== targetMonth) {
          const res = await callFunction("manageOperations", { action: "getFinanceOverview", month: targetMonth }).catch(() => null);
          if (res && res.overview) financeState.overviewReport = res.overview;
        }
        overviewForExport = financeState.overviewReport;
      }
      await exportWechatCashbookXlsx(financeState.cashbookReport, overviewForExport);
      showToast(isSingleFullMonth ? "已导出微信小程序出纳日记账与月度勾稽 (.xlsx)" : "已导出所选日期区间的出纳日记账 (.xlsx)");
    } else if (financeState.subTab === "ledger") {
      await exportWalletLedger();
    } else {
      if (!financeState.memberReport) await loadMemberFinanceReport();
      await exportMemberFinanceXlsx(displayedMemberFinanceReport.value || financeState.memberReport);
      showToast(financeState.memberKeyword.trim() ? "已导出当前筛选会员信息表 (.xlsx)" : "已导出会员信息表 (.xlsx)");
    }
  } catch (error) {
    showToast(error.message || "导出 Excel 失败");
  } finally {
    financeState.exporting = false;
  }
}

async function loadActiveTab(forceRefresh = false) {
  const map = {
    dashboard: loadDashboard,
    catalog: async () => {
      await loadCatalog({ force: forceRefresh });
    },
    orders: loadOrders,
    afterSales: loadAfterSales,
    inventory: loadInventoryLogs,
    finance: loadFinance,
    reservations: loadReservations,
    signups: loadSignups,
    customers: loadCustomers,
    recharges: loadRecharges,
    content: loadContent,
    analytics: loadAnalytics,
    audit: loadAuditLogs,
    notifications: loadNotificationLogs,
    system: loadSystemStatus,
    settings: loadSettings
  };
  return map[state.activeTab]?.();
}

async function withLoading(label, task) {
  const tab = state.activeTab;
  state.loading = label;
  state.loadingTab = tab;
  state.moduleError = "";
  try {
    await task();
    state.lastLoadedAt[tab] = new Date().toISOString();
  } catch (error) {
    const message = error.message || `${label}失败`;
    state.moduleError = message;
    showToast(message);
  } finally {
    // 仅当仍是当前 tab 才清 loading，避免快速切换时旧请求误关新页面的遮罩
    if (state.loadingTab === tab) {
      state.loading = "";
      state.loadingTab = "";
    }
  }
}

async function loadAdminProfile() {
  try {
    state.adminProfileError = "";
    const result = await callFunction("manageOperations", { action: "getAdminProfile" });
    state.adminProfile = result.admin || null;
  } catch (error) {
    state.adminProfile = null;
    state.adminProfileError = error.message || "权限资料加载失败";
  }
}

async function loadDashboard() {
  await withLoading("读取首页", async () => {
    const result = await callFunction("manageOperations", { action: "getDashboard" });
    state.dashboard = result.dashboard || {};
    state.summary = buildDashboardSummaryCards(state.dashboard.summary || {});
  });
}

async function loadProductCategories() {
  try {
    const result = await callFunction("manageCatalog", {
      action: "list",
      collection: "product_categories",
      includeHidden: true
    });
    state.productCategories = result.items || [];
  } catch (error) {
    // 类别加载失败不阻断商品列表；下拉回退到预设
    state.productCategories = state.productCategories || [];
  }
}

function openCategoryManager() {
  if (state.collection !== "tea_products" && state.collection !== "drinks") return;
  resetCategoryForm();
  state.categoryManagerOpen = true;
}

function closeCategoryManager() {
  state.categoryManagerOpen = false;
}

function editManagedCategory(item) {
  if (!item) return;
  categoryForm.id = item.id;
  categoryForm.name = item.name || "";
  categoryForm.sort = Number(item.sort) || 10;
  categoryForm.channel = item.channel || state.collection;
  categoryForm.visible = item.visible !== false;
  categoryForm.price = Math.max(0, Number(item.price) || 0);
  categoryForm.unit = item.unit || item.badge || (state.collection === "drinks" ? "道" : "");
  categoryForm.badge = item.badge || categoryForm.unit;
  categoryForm.serviceType = item.serviceType || (categoryForm.unit === "壶" ? "pot" : "tasting");
  categoryForm.tagline = item.tagline || "";
  categoryForm.brewStyle = item.brewStyle || "热泡茶";
  categoryForm.color = item.color || "";
  categoryForm.image = item.image || "";
}

function resetCategoryForm() {
  const isDrink = state.collection === "drinks";
  categoryForm.id = "";
  categoryForm.name = "";
  categoryForm.sort = 10 + managedCategoriesForCollection.value.length * 10;
  categoryForm.channel = isDrink ? "drinks" : "tea_products";
  categoryForm.visible = true;
  categoryForm.price = isDrink ? 58 : 0;
  categoryForm.unit = isDrink ? "道" : "";
  categoryForm.badge = isDrink ? "道" : "";
  categoryForm.serviceType = "tasting";
  categoryForm.tagline = "";
  categoryForm.brewStyle = "热泡茶";
  categoryForm.color = "";
  categoryForm.image = "";
  uploadState.category = "";
}

async function saveManagedCategory() {
  const name = String(categoryForm.name || "").trim();
  if (!name) {
    showToast(state.collection === "drinks" ? "请填写档位名称（如：初见）" : "请填写类别名称");
    return;
  }
  const channel = state.collection === "drinks" ? "drinks" : "tea_products";
  if (channel === "drinks" && Number(categoryForm.price) < 0) {
    showToast("档位价格不能为负数");
    return;
  }
  const id = String(categoryForm.id || "").trim()
    || (channel === "drinks" ? `drink-${Date.now()}` : `cat-tea-${Date.now()}`);
  const payload = {
    id,
    name,
    channel,
    sort: Math.max(0, Number(categoryForm.sort) || 0),
    visible: categoryForm.visible !== false
  };
  if (channel === "drinks") {
    const unit = String(categoryForm.unit || "道").trim() || "道";
    payload.price = Math.max(0, Number(categoryForm.price) || 0);
    payload.unit = unit;
    payload.badge = String(categoryForm.badge || unit).trim() || unit;
    payload.serviceType = categoryForm.serviceType || (unit === "壶" ? "pot" : "tasting");
    payload.tagline = String(categoryForm.tagline || "").trim();
    payload.brewStyle = String(categoryForm.brewStyle || "热泡茶").trim() || "热泡茶";
    payload.color = String(categoryForm.color || "").trim();
    if (categoryForm.image) payload.image = String(categoryForm.image).trim();
  }
  await withLoading(channel === "drinks" ? "保存档位" : "保存类别", async () => {
    const existing = (state.productCategories || []).find((item) => item.id === id);
    await callFunction("manageCatalog", {
      action: existing ? "update" : "create",
      collection: "product_categories",
      id,
      data: payload
    });
    await loadProductCategories();
    resetCategoryForm();
    showToast(channel === "drinks" ? "档位已保存" : "类别已保存");
  });
}

async function toggleManagedCategory(item) {
  if (!item || !item.id) return;
  const nextVisible = item.visible === false;
  await withLoading(nextVisible ? "启用类别" : "停用类别", async () => {
    await callFunction("manageCatalog", {
      action: "update",
      collection: "product_categories",
      id: item.id,
      data: { visible: nextVisible }
    });
    await loadProductCategories();
  });
}

async function removeManagedCategory(item) {
  if (!item || !item.id) return;
  const categoryRows = isTeaProductsCollection()
    ? (state.catalogItems || []).concat(state.giftBoxPlans || [])
    : (state.catalogItems || []);
  const used = categoryRows.some(
    (row) => row.removed !== true && String(row.category || "").trim() === String(item.name || "").trim()
  );
  if (used) {
    showToast(`「${item.name}」下仍有商品，请先改商品类别后再删除`);
    return;
  }
  const reason = window.prompt("删除类别需填写原因（可恢复列表不再展示）", "清理未使用类别");
  if (reason === null) return;
  if (!String(reason || "").trim()) {
    showToast("删除类别需填写操作原因");
    return;
  }
  await withLoading("删除类别", async () => {
    // 先下架再软删除，与商品删除流程一致
    if (item.visible !== false) {
      await callFunction("manageCatalog", {
        action: "delete",
        collection: "product_categories",
        id: item.id,
        reason: String(reason).trim()
      });
    }
    await callFunction("manageCatalog", {
      action: "remove",
      collection: "product_categories",
      id: item.id,
      reason: String(reason).trim()
    });
    await loadProductCategories();
  });
}

/** 商品保存时：若类别尚不在配置表，自动登记（茶叶）；堂饮须先建档位 */
async function ensureProductCategory(name, channel) {
  const catName = String(name || "").trim();
  if (!catName || (channel !== "tea_products" && channel !== "drinks")) return;
  const exists = (state.productCategories || []).some(
    (item) => item.channel === channel
      && item.removed !== true
      && String(item.name || "").trim() === catName
  );
  if (exists) return;
  // 堂饮分类=档位，含价格；禁止用茶名误建空档位
  if (channel === "drinks") {
    throw new Error("请先在「配置档位」中创建档位（初见/知味…），再添加茶品");
  }
  const id = `cat-tea-${Date.now()}`;
  const maxSort = managedCategoriesForCollection.value.reduce(
    (max, item) => Math.max(max, Number(item.sort) || 0),
    0
  );
  await callFunction("manageCatalog", {
    action: "create",
    collection: "product_categories",
    data: {
      id,
      name: catName,
      channel,
      sort: maxSort + 10,
      visible: true
    }
  });
  await loadProductCategories();
}

/** 堂饮：选中类别名时同步 categoryId（档位 id） */
function syncDrinkCategoryIdFromName() {
  if (!isDrinksCollection()) return;
  const name = String(forms.catalog.category || "").trim();
  const tier = managedCategoriesForCollection.value.find(
    (item) => String(item.name || "").trim() === name
  );
  forms.catalog.categoryId = tier ? tier.id : "";
}

/** 商品列表内存缓存：避免切换 tab/集合时每次都白等云函数 */
const CATALOG_CACHE_TTL = 30 * 1000;
const catalogCache = {};

/** 写操作后失效缓存，保证下次读取拿到新数据 */
function invalidateCatalogCache(collection) {
  const key = collection || state.collection;
  if (key) delete catalogCache[key];
}

async function loadCatalog(options = {}) {
  const collection = state.collection;
  const force = options.force === true;
  const cached = catalogCache[collection];
  const fresh = cached && (Date.now() - cached.at) < CATALOG_CACHE_TTL;

  // 有新鲜缓存且非强制刷新：先秒开渲染，再后台静默刷新，避免切换 tab 白等云函数
  if (fresh && !force) {
    state.catalogItems = cached.items;
    loadCatalog({ force: true });
    return;
  }

  await withLoading(force ? "刷新商品" : "读取商品", async () => {
    const [result] = await Promise.all([
      callFunction("manageCatalog", {
        action: "list",
        collection,
        includeHidden: true
      }),
      supportsProductShelf() ? loadProductCategories() : Promise.resolve()
    ]);
    state.catalogItems = result.items || [];
    // 礼盒是统一目录的增强数据源；失败时普通商品仍须立即可管理。
    if (isTeaProductsCollection(collection)) {
      fetchGiftBoxPlans().catch((error) => {
        state.giftBoxPlans = [];
        showToast(error.message || "自选礼盒加载失败，普通商品已正常显示");
      });
    }
    catalogCache[collection] = { items: state.catalogItems, at: Date.now() };
    // 抽屉打开时：同步表单到最新数据；关闭时只维护列表高亮，不强行打开编辑
    const preferredId = state.selectedCatalogId || forms.catalog.id;
    if (state.catalogDrawerOpen && preferredId) {
      const found = state.catalogItems.find((item) => item.id === preferredId);
      if (found) {
        state.selectedCatalogId = preferredId;
        editCatalog(found);
        return;
      }
      if (isCreatingCatalog.value) return;
    }
    if (preferredId && state.catalogItems.some((item) => item.id === preferredId)) {
      state.selectedCatalogId = preferredId;
      return;
    }
    state.selectedCatalogId = "";
  });
}

function selectCollection(key) {
  // 商品中心切商城商品/堂饮/活动；茶室已并入设置管理
  state.collection = key;
  state.selectedCatalogId = "";
  state.catalogDrawerOpen = false;
  state.giftBoxEditorOpen = false;
  state.selectedCatalogIds = [];
  filters.catalogShelf = "";
  filters.catalogCategory = "";
  filters.catalogFlag = "";
  filters.catalogProductType = "";
  loadCatalog();
}

function closeCatalogDrawer() {
  state.catalogDrawerOpen = false;
  closeYearPicker();
}

function resetFixedGiftBox() {
  resetCatalog();
  forms.catalog.productType = "fixed_giftbox";
  forms.catalog.category = "礼盒";
  syncCatalogCategoryChoice();
}

function resetCatalog() {
  state.giftBoxEditorOpen = false;
  const nextId = isDrinksCollection()
    ? `drink-item-${Date.now()}`
    : `${state.collection}-${Date.now()}`;
  state.selectedCatalogId = nextId;
  state.catalogDrawerOpen = true;
  const baseStatus = state.collection === "events" ? "敬请期待" : "上架";
  const defaultCategory = categoryPresetsForCollection()[0]
    || managedCategoryNames.value[0]
    || "";
  Object.assign(forms.catalog, emptyCatalog(), {
    id: nextId,
    status: baseStatus,
    category: defaultCategory,
    categoryId: "",
    groupName: "",
    subtitle: "",
    shelfStatus: "on",
    image: "",
    thumb: "",
    price: 0,
    stock: 0,
    unit: "",
    brewStyle: "",
    serviceType: "",
    specs: isTeaProductsCollection() ? [emptyCatalogSpec()] : [],
    teaGroups: []
  });
  syncCatalogCategoryChoice();
  syncDrinkCategoryIdFromName();
  syncCatalogDateFields();
  // 堂饮新建：默认档位已选，直接带出档位价（可改，0=留空跟随档位）
  if (isDrinksCollection() && !Number(forms.catalog.price)) {
    forms.catalog.price = drinkTierPrice.value;
  }
}

function editCatalog(item) {
  state.giftBoxEditorOpen = false;
  if (!item) {
    resetCatalog();
    return;
  }
  state.selectedCatalogId = item.id;
  state.catalogDrawerOpen = true;
  const fallbackTeaCost = item.teaCostYuan !== undefined && item.teaCostYuan !== null && item.teaCostYuan !== ""
    ? Math.max(0, Number(item.teaCostYuan) || 0)
    : 0;
  const fallbackBoxCost = item.boxCostYuan !== undefined && item.boxCostYuan !== null && item.boxCostYuan !== ""
    ? Math.max(0, Number(item.boxCostYuan) || 0)
    : 0;
  const specs = normalizeCatalogSpecs(item.specs).map((spec) => ({
    ...spec,
    teaCostYuan: spec.teaCostYuan !== undefined && spec.teaCostYuan !== null && spec.teaCostYuan !== ""
      ? spec.teaCostYuan
      : fallbackTeaCost,
    boxCostYuan: spec.boxCostYuan !== undefined && spec.boxCostYuan !== null && spec.boxCostYuan !== ""
      ? spec.boxCostYuan
      : fallbackBoxCost
  }));
  Object.assign(forms.catalog, emptyCatalog(), item, {
    teaCostYuan: fallbackTeaCost,
    boxCostYuan: fallbackBoxCost,
    productType: isTeaProductsCollection() ? catalogProductType(item) : "simple",
    specs: isTeaProductsCollection()
      ? (specs.length
        ? specs
        : [{
          label: String(item.unit || "").trim() || "默认规格",
          weight: "",
          price: Math.max(0, Number(item.price) || 0),
          teaCostYuan: fallbackTeaCost,
          boxCostYuan: fallbackBoxCost,
          stock: Math.max(0, Number(item.stock) || 0)
        }])
      : [],
    teaGroups: [],
    categoryId: item.categoryId || "",
    groupName: item.groupName || "",
    subtitle: item.subtitle || "",
    shelfStatus: deriveCatalogShelfStatus(item),
    images: Array.isArray(item.images) && item.images.length
      ? item.images.slice()
      : (item.image ? [item.image] : [])
  });
  if (forms.catalog.image && !forms.catalog.thumb) {
    forms.catalog.thumb = forms.catalog.image;
  }
  // 旧档位文档（teaGroups）不应在茶品列表里编辑；仍尽量展示
  if (isDrinksCollection() && Array.isArray(item.teaGroups) && item.teaGroups.length && !item.categoryId) {
    showToast("这是旧版档位数据，请用「配置档位」维护档位，茶品请新建");
  }
  syncCatalogCategoryChoice();
  syncDrinkCategoryIdFromName();
  syncCatalogDateFields();
}

async function saveCatalog() {
  try {
    assertText(forms.catalog.id, "请填写资料 ID");
    if (state.collection !== "events") assertText(forms.catalog.name || forms.catalog.title, "请填写名称");
    if (!isDrinksCollection() && !isTeaProductsCollection()) {
      assertNonNegative(forms.catalog.price, "价格不能为负数");
      assertNonNegative(forms.catalog.stock, "库存不能为负数");
    }
    if (isTeaProductsCollection() || isDrinksCollection() || state.collection === "events") {
      if (catalogCategoryChoice.value !== SELECT_CUSTOM_VALUE && catalogCategoryChoice.value) {
        forms.catalog.category = catalogCategoryChoice.value;
      }
      assertText(forms.catalog.category, isDrinksCollection() ? "请选择所属档位（初见/知味…）" : "请选择或填写分类");
    }
    if (supportsProductShelf()) {
      applyCatalogShelfStatus(forms.catalog.shelfStatus || "on");
    }
    if (isTeaProductsCollection()) {
      if (!["simple", "fixed_giftbox"].includes(forms.catalog.productType)) {
        throw new Error("商品类型不正确");
      }
      const rawSpecs = (Array.isArray(forms.catalog.specs) ? forms.catalog.specs : []).filter(
        (spec) => spec && String(spec.label || spec.unit || "").trim()
      );
      if (!rawSpecs.length) throw new Error("请至少填写 1 个销售规格");
      for (const rawSpec of rawSpecs) {
        const specLabel = String(rawSpec.label || rawSpec.unit || "").trim();
        parseRequiredCostYuan(rawSpec.teaCostYuan, `规格「${specLabel}」茶叶成本`);
        if (forms.catalog.productType === "fixed_giftbox") {
          parseRequiredCostYuan(rawSpec.boxCostYuan, `规格「${specLabel}」礼盒成本`);
        }
      }
      const specs = normalizeCatalogSpecs(forms.catalog.specs);
      if (!specs.length) throw new Error("请至少填写 1 个销售规格");
      for (const spec of specs) {
        if (spec.price < 0) throw new Error("规格价格不能为负数");
        if (spec.stock < 0) throw new Error("规格库存不能为负数");
      }
      forms.catalog.specs = specs;
      forms.catalog.teaCostYuan = specs[0].teaCostYuan ?? 0;
      forms.catalog.boxCostYuan = forms.catalog.productType === "fixed_giftbox" ? (specs[0].boxCostYuan ?? 0) : 0;
      syncCatalogPriceFromSpecs();
      syncCatalogStockFromSpecs();
      forms.catalog.year = String(forms.catalog.year || "").trim();
    }
    if (isDrinksCollection()) {
      syncDrinkCategoryIdFromName();
      if (!forms.catalog.categoryId) {
        const tier = managedCategoriesForCollection.value.find(
          (item) => String(item.name || "").trim() === String(forms.catalog.category || "").trim()
        );
        if (!tier) throw new Error("请先在「配置档位」创建档位，再添加该档位下的茶品");
        forms.catalog.categoryId = tier.id;
      }
      forms.catalog.groupName = String(forms.catalog.groupName || "").trim();
      // 茶品价格可单独设置：>0 覆盖档位价；0/空 = 跟随档位价
      forms.catalog.price = Math.max(0, Number(forms.catalog.price) || 0);
      forms.catalog.teaCostYuan = parseRequiredCostYuan(forms.catalog.teaCostYuan, "茶叶成本");
      forms.catalog.stock = 0;
      delete forms.catalog.teaGroups;
    }
    // 多图归一：第一张作为主图/缩略图（列表与旧页面继续读 image/thumb）
    if (Array.isArray(forms.catalog.images) && forms.catalog.images.length) {
      forms.catalog.image = forms.catalog.images[0];
      forms.catalog.thumb = forms.catalog.images[0];
    }
    // 商品表单只有一个主图入口，保存时始终同步缩略图，避免商城列表继续使用旧图。
    if (forms.catalog.image) {
      forms.catalog.thumb = forms.catalog.image;
    }
    if (!String(forms.catalog.image || "").trim()) {
      throw new Error(isTeaProductsCollection() ? "请上传商品主图" : "请上传图片");
    }
    if (!isUrlish(forms.catalog.image) || !isUrlish(forms.catalog.thumb)) {
      throw new Error("请重新上传图片（需为云存储或网络地址）");
    }
    if (state.collection === "events") {
      assertText(forms.catalog.title || forms.catalog.name, "请填写活动标题");
      if (catalogDateIso.value) {
        forms.catalog.date = formatEventDateDisplay(catalogDateIso.value) || forms.catalog.date;
      }
      forms.catalog.time = normalizeEventTime(forms.catalog.time);
      assertText(forms.catalog.status, "请选择活动状态");
      if (Number(forms.catalog.signed || 0) > Number(forms.catalog.quota || 0)) throw new Error("已报名不能大于名额");
    }
  } catch (error) {
    showToast(error.message);
    return;
  }
  const existing = state.catalogItems.find((item) => item.id === forms.catalog.id);
  const action = existing ? "update" : "create";
  const payload = { ...forms.catalog };
  delete payload.shelfStatus;
  if (!isTeaProductsCollection()) delete payload.productType;
  if (isTeaProductsCollection()) {
    payload.specs = normalizeCatalogSpecs(payload.specs);
    delete payload.teaGroups;
    delete payload.tagline;
    delete payload.brewStyle;
    delete payload.serviceType;
    delete payload.categoryId;
    delete payload.groupName;
    delete payload.subtitle;
  } else if (isDrinksCollection()) {
    payload.category = String(payload.category || "").trim();
    payload.categoryId = String(payload.categoryId || "").trim();
    payload.groupName = String(payload.groupName || "").trim();
    payload.subtitle = String(payload.subtitle || "").trim();
    payload.price = Math.max(0, Number(payload.price) || 0);
    delete payload.specs;
    delete payload.teaGroups;
    delete payload.origin;
    delete payload.year;
    delete payload.taste;
    delete payload.roast;
    delete payload.tagline;
    delete payload.brewStyle;
    delete payload.serviceType;
    delete payload.unit;
    delete payload.badge;
  } else {
    delete payload.specs;
    delete payload.teaGroups;
    delete payload.categoryId;
    delete payload.groupName;
    delete payload.subtitle;
  }
  const needsReason = action === "update" && hasSensitiveCatalogChange(existing, payload);
  const reason = needsReason
    ? await promptActionReason(`保存 ${displayName(forms.catalog)} 的价格、库存、名额或状态`)
    : "";
  if (needsReason && !reason) return;
  const savingId = String(forms.catalog.id || "").trim();
  await withLoading(action === "create" ? "新建商品" : "保存资料", async () => {
    if (isTeaProductsCollection() || isDrinksCollection()) {
      await ensureProductCategory(payload.category, state.collection);
    }
    await callFunction("manageCatalog", {
      action,
      collection: state.collection,
      id: savingId,
      reason,
      data: payload
    });
    state.selectedCatalogId = savingId;
    showToast(action === "create" ? "新商品已添加" : "资料已保存");
    closeCatalogDrawer();
    invalidateCatalogCache(state.collection);
    await loadCatalog({ force: true });
  });
}

function isCatalogRemoved(item) {
  return !!(item && item.removed === true);
}

/** 已下架且未删除（活动历史用 deleted 表示下架） */
function isCatalogOffShelf(item) {
  if (!item || isCatalogRemoved(item)) return false;
  return item.visible === false || item.deleted === true;
}

function catalogStatusLabel(item) {
  if (isCatalogRemoved(item)) return "已删除";
  const shelf = deriveCatalogShelfStatus(item);
  if (shelf === "draft") return "草稿";
  if (shelf === "off" || isCatalogOffShelf(item)) return "已下架";
  return item.status || "上架";
}

async function toggleCatalog(item) {
  if (isCatalogRemoved(item)) {
    showToast("已删除的资料不可恢复，请重新创建");
    return;
  }
  const restore = isCatalogOffShelf(item);
  if (!restore && !(await requireTypedConfirm(`确认下架 ${displayName(item)}？`, item.id || displayName(item)))) return;
  const reason = await promptActionReason(`${restore ? "恢复" : "下架"} ${displayName(item)}`);
  if (!reason) return;
  await withLoading(restore ? "恢复资料" : "下架资料", async () => {
    await callFunction("manageCatalog", {
      action: restore ? "restore" : "delete",
      collection: state.collection,
      id: item.id,
      reason
    });
    showToast(restore ? "已恢复" : "已下架");
    invalidateCatalogCache(state.collection);
    await loadCatalog({ force: true });
  });
}

/** 行业规则：须先下架，再软删除；二次确认 + 原因审计 */
async function removeCatalog(item) {
  if (!item?.id) return;
  if (isCatalogRemoved(item)) {
    showToast("资料已删除");
    return;
  }
  if (!isCatalogOffShelf(item)) {
    showToast("请先下架后再删除");
    return;
  }
  const name = displayName(item);
  if (!(await requireTypedConfirm(
    `确认删除「${name}」？删除后列表不再显示，历史订单中的信息仍保留。此操作不可恢复上架。`,
    item.id || name
  ))) return;
  const reason = await promptActionReason(`删除 ${name}`);
  if (!reason) return;
  await withLoading("删除资料", async () => {
    await callFunction("manageCatalog", {
      action: "remove",
      collection: state.collection,
      id: item.id,
      reason
    });
    if (state.selectedCatalogId === item.id) {
      closeCatalogDrawer();
    }
    showToast("已删除");
    invalidateCatalogCache(state.collection);
    await loadCatalog({ force: true });
  });
}

function orderListQueryPayload() {
  const payload = {
    bizType: filters.orderBizType,
    keyword: filters.orderKeyword
  };
  if (filters.orderQueue === "todo") {
    payload.queue = "todo";
  } else if (filters.orderStatus) {
    payload.status = filters.orderStatus;
  }
  return payload;
}

function setOrderQueue(queue) {
  filters.orderQueue = queue === "all" ? "all" : "todo";
  if (filters.orderQueue === "todo") {
    filters.orderStatus = "";
  }
  resetPageAndLoad("orders", loadOrders);
}

function setOrderBizType(bizType) {
  filters.orderBizType = bizType || "";
  // 切换业务线时保持待办视图，符合店员「先干活」心智
  if (!filters.orderQueue) {
    filters.orderQueue = "todo";
  }
  resetPageAndLoad("orders", loadOrders);
}

async function loadOrders() {
  await withLoading("读取订单", async () => {
    const result = await callFunction("manageOperations", {
      action: "listOrders",
      ...orderListQueryPayload(),
      ...pagePayload("orders")
    });
    state.orders = result.orders || [];
    setPageMeta("orders", result.page);
    state.orderListMeta = {
      queue: result.meta?.queue || filters.orderQueue || "",
      bizType: result.meta?.bizType || filters.orderBizType || "",
      statuses: Array.isArray(result.meta?.statuses) ? result.meta.statuses : [],
      todoTotal: Number(result.meta?.todoTotal ?? result.page?.total) || 0,
      allTotal: result.meta?.allTotal != null ? Number(result.meta.allTotal) : null
    };
    state.selectedOrderId = state.orders[0]?._id || "";
  });
}

async function loadAfterSales() {
  await withLoading("读取售后", async () => {
    const result = await callFunction("manageOperations", {
      action: "listAfterSales",
      status: filters.afterSaleStatus,
      keyword: filters.afterSaleKeyword,
      ...pagePayload("afterSales")
    });
    state.afterSales = result.orders || [];
    setPageMeta("afterSales", result.page);
    state.selectedAfterSaleId = state.afterSales[0]?._id || "";
    fillAfterSaleForm(selectedAfterSale.value);
  });
}

function fillAfterSaleForm(order) {
  Object.assign(afterSaleForm, {
    status: order?.afterSaleStatus || "审核中",
    refundAmount: Number(order?.refundAmount || 0),
    reason: order?.afterSaleReason || "",
    note: order?.afterSaleNote || "",
    skipAutoRefund: false
  });
}

async function saveAfterSale(order) {
  if (!order) return;
  if (!["申请售后", "审核中", "已退款", "已拒绝", "已关闭", "处理中"].includes(afterSaleForm.status)) {
    showToast("请选择有效售后状态");
    return;
  }
  const refundAmount = Number(afterSaleForm.refundAmount || 0);
  if (refundAmount > Number(order.total || 0)) {
    showToast("退款金额不能大于订单金额");
    return;
  }
  const payMode = String(order.payMode || "").toLowerCase();
  const willTriggerRefund = afterSaleForm.status === "已退款"
    && !afterSaleForm.skipAutoRefund
    && ["wechat", "balance"].includes(payMode)
    && ["paid", "partial_refunded"].includes(order.payStatus)
    && refundAmount > Number(order.refundAmount || 0) + 0.001;
  if (willTriggerRefund) {
    const channelLabel = payMode === "balance" ? "会员余额" : "微信支付";
    const delta = Math.max(0, refundAmount - Number(order.refundAmount || 0));
    const confirmed = await confirmRisk(
      "确认发起原路退款",
      `将通过【${channelLabel}】向顾客原路退款 ¥${delta.toFixed(2)}（订单累计退款 ¥${refundAmount.toFixed(2)}）。若你已在微信商户平台手动退过款，请取消并勾选「仅登记状态」。`,
      "确认原路退款"
    );
    if (!confirmed) return;
  }
  await withLoading(willTriggerRefund ? "正在发起原路退款" : "保存售后", async () => {
    const result = await callFunction("manageOperations", {
      action: "updateAfterSale",
      orderId: order._id,
      orderNo: order.orderNo,
      afterSaleStatus: afterSaleForm.status,
      refundAmount,
      reason: afterSaleForm.reason,
      note: afterSaleForm.note,
      skipAutoRefund: afterSaleForm.skipAutoRefund === true
    });
    showToast((result && result.message) || "售后状态已保存");
    await loadAfterSales();
  });
}

async function startAfterSale(order) {
  if (!order) return;
  await withLoading("转入售后", async () => {
    await callFunction("manageOperations", {
      action: "updateAfterSale",
      orderId: order._id,
      orderNo: order.orderNo,
      afterSaleStatus: "审核中",
      refundAmount: Number(order.refundAmount || 0),
      reason: order.afterSaleReason || "后台发起售后处理",
      note: order.afterSaleNote || ""
    });
    showToast("已转入售后");
    state.activeTab = "afterSales";
    await loadAfterSales();
    selectAfterSale(state.afterSales.find((item) => item._id === order._id) || order);
  });
}

async function loadInventoryLogs() {
  await withLoading("读取库存流水", async () => {
    const result = await callFunction("manageOperations", {
      action: "listInventoryLogs",
      keyword: filters.inventoryKeyword,
      ...pagePayload("inventory")
    });
    state.inventoryLogs = result.logs || [];
    setPageMeta("inventory", result.page);
  });
}

async function loadInventoryProductOptions() {
  try {
    const result = await callFunction("manageCatalog", {
      action: "list",
      collection: inventoryForm.collection,
      includeHidden: true
    });
    inventoryProductOptions.value = (result.items || [])
      .filter((item) => item && item.id && !item.removed)
      .map((item) => ({
        id: item.id,
        name: displayName(item),
        stock: item.stock
      }));
  } catch (_error) {
    inventoryProductOptions.value = [];
  }
}

function openInventoryDrawer() {
  inventoryForm.id = "";
  inventoryForm.delta = 0;
  inventoryForm.note = "";
  openDrawer("inventory");
  loadInventoryProductOptions();
}

function onInventoryCollectionChange() {
  inventoryForm.id = "";
  loadInventoryProductOptions();
}

async function adjustInventory() {
  if (!inventoryForm.id.trim()) {
    showToast("请选择商品");
    return;
  }
  if (!Number.isFinite(Number(inventoryForm.delta)) || Number(inventoryForm.delta) === 0) {
    showToast("调整数量不能为 0");
    return;
  }
  if (!inventoryForm.note.trim()) {
    showToast("请填写库存调整原因");
    return;
  }
  await withLoading("调整库存", async () => {
    await callFunction("manageOperations", {
      action: "adjustInventory",
      collection: inventoryForm.collection,
      id: inventoryForm.id,
      delta: Number(inventoryForm.delta),
      note: inventoryForm.note
    });
    showToast("库存已调整");
    inventoryForm.delta = 0;
    inventoryForm.note = "";
    await loadInventoryLogs();
    await loadInventoryProductOptions();
  });
}

async function loadAuditLogs() {
  await withLoading("读取审计日志", async () => {
    const result = await callFunction("manageOperations", {
      action: "listAuditLogs",
      keyword: filters.auditKeyword,
      ...pagePayload("audit")
    });
    state.auditLogs = result.logs || [];
    setPageMeta("audit", result.page);
    state.selectedAuditLogId = state.auditLogs[0]?._id || "";
  });
}

async function loadNotificationLogs() {
  await withLoading("读取通知日志", async () => {
    const result = await callFunction("manageOperations", {
      action: "listNotificationLogs",
      keyword: filters.notificationKeyword,
      ...pagePayload("notifications")
    });
    state.notificationLogs = result.logs || [];
    setPageMeta("notifications", result.page);
  });
}

async function sendTestNotice() {
  if (!noticeTestForm.openid.trim()) {
    showToast("请填写 OpenID");
    return;
  }
  await withLoading("发送测试通知", async () => {
    await callFunction("manageOperations", {
      action: "sendTestNotice",
      kind: noticeTestForm.kind,
      openid: noticeTestForm.openid,
      payload: {
        room: "禾煦书茶空间",
        day: new Date().toISOString().slice(0, 10),
        time: "15:00",
        status: "测试通知",
        note: noticeTestForm.note
      }
    });
    showToast("测试通知已提交");
    await loadNotificationLogs();
  });
}

async function loadSystemStatus() {
  await withLoading("系统体检", async () => {
    const result = await callFunction("manageOperations", {
      action: "getSystemStatus",
      packageInfo: PACKAGE_INFO
    });
    state.systemStatus = result;
  });
}

async function fetchRoomResources() {
  try {
    const result = await callFunction("manageCatalog", {
      action: "list",
      collection: "rooms",
      includeHidden: true
    });
    return (result.items || []).filter((item) => item && item.removed !== true);
  } catch (_error) {
    return state.roomResources || [];
  }
}

async function ensureReservationWorkspaceContext() {
  if (!state.settings || !Object.keys(state.settings).length || !state.settings.bookingOpenTime) {
    try {
      const result = await callFunction("manageOperations", { action: "getSettings" });
      state.settings = Object.assign({}, state.settings || {}, result.settings || {});
    } catch (_error) {
      // 台历回退默认 10:00–21:30
    }
  }
  state.roomResources = await fetchRoomResources();
}

async function loadReservations() {
  await withLoading("读取预约", async () => {
    await ensureReservationWorkspaceContext();
    const isBoard = state.reservationView === "board";
    const payload = {
      action: "listReservations",
      ...(isBoard
        ? {
            startDay: state.reservationRangeStart,
            endDay: addDaysToDateStr(state.reservationRangeStart, 6),
            // 周视图需要拉齐整周；云函数单页上限为 100。
            page: 1,
            pageSize: 100
          }
        : {
            status: filters.reservationStatus,
            keyword: filters.reservationKeyword,
            ...pagePayload("reservations")
          })
    };
    const result = await callFunction("manageOperations", payload);
    state.reservations = result.reservations || [];
    setPageMeta("reservations", result.page);
    const selectableRows = isBoard
      ? (state.reservations || []).filter(
          (item) => (item.day || item.date || "").slice(0, 10) === state.reservationCalendarDate
        )
      : (state.reservations || []);
    if (state.selectedReservationId) {
      const still = selectableRows.some((item) => item._id === state.selectedReservationId);
      if (!still) state.selectedReservationId = selectableRows[0]?._id || "";
    } else if (selectableRows.length) {
      const pending = selectableRows.find((item) => /待支付|已确认|异常/.test(String(item.status || "")));
      state.selectedReservationId = (pending || selectableRows[0])._id;
    } else {
      state.selectedReservationId = "";
    }
  });
}

function switchReservationView(view) {
  if (!['board', 'list'].includes(view) || state.reservationView === view) return;
  state.reservationView = view;
  resetPageAndLoad("reservations", loadReservations);
}

function addDaysToDateStr(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function shiftReservationRange(stepRanges) {
  const ranges = Number(stepRanges) || 0;
  const today = localDateKey();
  const nextStart = addDaysToDateStr(state.reservationRangeStart, ranges * 7);
  state.reservationRangeStart = nextStart < today ? today : nextStart;
  state.reservationCalendarDate = state.reservationRangeStart;
  resetPageAndLoad("reservations", loadReservations);
}

function resetReservationRangeToday() {
  const today = localDateKey();
  state.reservationRangeStart = today;
  state.reservationCalendarDate = today;
  resetPageAndLoad("reservations", loadReservations);
}

function openReservationSlot(slot) {
  const record = slot?.record || (slot?.records && slot.records[0]);
  if (record) selectReservation(record);
}

const RESERVATION_WEEK_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
function weekDayLabel(day) {
  const date = new Date(`${day}T00:00:00`);
  return RESERVATION_WEEK_LABELS[date.getDay()] || "";
}

const todayKeyStr = localDateKey();

function reservationPrimaryHint(row) {
  if (!row) return "";
  const status = row.status || "";
  if (/待支付/.test(status)) return "顾客尚未支付，超时将自动释放时段。";
  if (/已确认/.test(status)) return "已付费待到店：可标记完成或未到店；取消须选择退款策略。";
  if (/异常/.test(status)) return "支付或状态异常，请核对后退款或恢复。";
  if (/已完成/.test(status)) return "服务已完成；如需售后可发起退款。";
  if (/未到店/.test(status)) return "终态：未到店（预付款默认不退，除非售后退款策略另议）。";
  if (/已取消/.test(status)) return "已取消，时段已释放。";
  return "查看明细并按状态操作。";
}

async function loadSignups() {
  await withLoading("读取报名", async () => {
    const result = await callFunction("manageOperations", {
      action: "listSignups",
      status: filters.signupStatus,
      keyword: filters.signupKeyword,
      ...pagePayload("signups")
    });
    state.signups = result.signups || [];
    setPageMeta("signups", result.page);
    state.selectedSignupId = state.signups[0]?._id || "";
  });
}

async function loadCustomers() {
  await withLoading("读取会员", async () => {
    const result = await callFunction("manageOperations", {
      action: "listCustomers",
      memberOnly: true,
      keyword: filters.customerKeyword,
      ...pagePayload("customers")
    });
    state.customers = result.customers || [];
    state.customerSummary = Object.assign({ totalMembers: 0, totalBalance: 0, monthRecharge: 0, matchedMembers: 0 }, result.summary || {});
    setPageMeta("customers", result.page);
    state.selectedCustomerId = state.customers[0]?.id || "";
  });
}

async function loadRecharges() {
  await withLoading("读取充值记录", async () => {
    const result = await callFunction("manageOperations", {
      action: "listRecharges",
      status: filters.rechargeStatus,
      keyword: filters.rechargeKeyword,
      ...pagePayload("recharges")
    });
    state.recharges = result.recharges || [];
    state.rechargeSummary = Object.assign({
      totalCount: 0, paidCount: 0, totalRechargeFen: 0, monthRechargeFen: 0, wechatRechargeFen: 0, frozenPendingFen: 0
    }, result.summary || {});
    setPageMeta("recharges", result.page);
  });
}

function rechargePayLabel(row) {
  const txn = row.transactionId;
  if (txn) return "微信支付";
  if (row.payMode === "balance") return "余额";
  if (row.payMode === "manual") return "后台录入";
  return "—";
}

function rechargeStatusLabel(row) {
  const s = String(row.status || "").toLowerCase();
  const pay = String(row.payStatus || "");
  if (pay === "paid") return { text: "已支付", tone: "good" };
  if (pay === "refunded") return { text: "已退款", tone: "neutral" };
  if (pay === "refunding") return { text: "退款中", tone: "warn" };
  if (pay === "amount_mismatch" || pay === "exception") return { text: "异常", tone: "bad" };
  if (s === "pending" || pay === "pending") return { text: "待支付", tone: "warn" };
  if (s === "failed" || pay === "failed") return { text: "失败", tone: "bad" };
  return { text: pay || s || "—", tone: "neutral" };
}

function rechargeShippingLabel(row) {
  if (row.wxShippingSkip === true) return { text: "已忽略", tone: "neutral" };
  if (row.wxShippingUploaded === true) return { text: "已同步", tone: "good" };
  if (row.transactionId && row.payStatus === "paid") {
    return { text: "同步失败", tone: "bad", error: row.wxShippingError || "未上传" };
  }
  return { text: "—", tone: "neutral" };
}

async function deleteCustomerData(customer) {
  if (!customer) return;
  const name = customerDisplayName(customer);
  const confirmed = await requireTypedConfirm(`确认删除/匿名化 ${name} 的个人信息？订单、预约、报名会保留经营记录，但姓名、手机号、地址、备注和用户关联会被清空。`, customer.phone || customer.id);
  if (!confirmed) return;
  const reason = await promptActionReason(`删除/匿名化 ${name} 的个人数据`);
  if (!reason) return;
  await withLoading("删除用户数据", async () => {
    const result = await callFunction("manageOperations", {
      action: "deleteCustomerData",
      customerId: customer.id,
      openid: customer.openid,
      phone: customer.phone,
      reason
    });
    const counts = result.counts || {};
    const total = Object.values(counts).reduce((sum, value) => sum + Number(value || 0), 0);
    showToast(total ? `已处理 ${total} 条相关数据` : "未找到可处理的数据");
    await loadCustomers();
  });
}

/** 会员余额调整：非目录商品柜台扣款（如礼盒）或补偿/赠送；走审计原因。 */
async function adjustMemberBalance() {
  const customer = selectedCustomer.value;
  if (!customer) {
    showToast("请先选择会员");
    return;
  }
  const result = await openActionDialog({
    mode: "balance_adjust",
    title: "会员余额调整",
    message: `${customerDisplayName(customer)} 当前余额 ¥${money(customer.balance)}（本金 ¥${money(customer.principalBalance)} · 赠送 ¥${money(customer.bonusBalance)}）。非目录商品（如礼盒）可在此直接扣减余额；扣款流水进入该会员余额明细并写入审计日志。`,
    confirmText: "确认调整",
    danger: true
  });
  if (!result) {
    return;
  }
  await withLoading("调整余额", async () => {
    await callFunction("manageOperations", {
      action: "adjustMemberBalance",
      memberId: customer.memberId || "",
      openid: customer.openid || "",
      amountYuan: result.amount,
      direction: result.direction,
      reason: result.reason,
      productSummary: result.productSummary || "",
      teaCostYuan: result.teaCostYuan,
      boxCostYuan: result.boxCostYuan,
      requestId: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    });
    showToast(result.direction === "debit" ? "余额已扣减" : "余额已增加");
    await loadCustomers();
  });
}

async function exportCustomerData(customer) {
  if (!customer) return;
  const name = customerDisplayName(customer);
  const reason = await promptActionReason(`导出 ${name} 的个人数据`);
  if (!reason) return;
  await withLoading("导出用户数据", async () => {
    const result = await callFunction("manageOperations", {
      action: "exportCustomerData",
      customerId: customer.id,
      openid: customer.openid,
      phone: customer.phone,
      reason
    });
    const data = result.data || {};
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hexu-customer-${customer.phone || customer.id || Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("用户数据已导出");
  });
}

async function updateRecord(type, id, status) {
  if (type === "reservation") {
    await updateReservationRecord(id, status);
    return;
  }
  let adminNote = "";
  if (status === "已取消") {
    if (!(await requireTypedConfirm(`确认取消这条报名？`, id))) return;
    adminNote = await promptActionReason("取消报名");
    if (!adminNote) return;
  }
  await withLoading("更新状态", async () => {
    await callFunction("manageOperations", {
      action: "updateSignup",
      id,
      status,
      adminNote
    });
    showToast("状态已更新");
    await loadSignups();
  });
}

/**
 * 茶室预约后台状态机：
 * - 待支付：仅可取消（不退款）
 * - 已确认(已付)：服务完成 / 未到店 / 取消（须选退款策略，含部分退）
 * - 异常待处理(已付)：可恢复已确认 / 取消
 * - 已完成：售后退款（全额/部分）
 * - 已取消、未到店：终态
 */
async function updateReservationRecord(id, status, actionKey = "") {
  const row = state.reservations.find((item) => item._id === id) || selectedReservation.value;
  if (!row) {
    showToast("预约不存在");
    return;
  }

  const advanceHours = getReservationCancelAdvanceHours();
  const remainingYuan = reservationRemainingRefundYuan(row);

  // 售后退款（业务状态保持已完成）
  if (actionKey === "aftersale" || status === "__aftersale__") {
    if (remainingYuan <= 0) {
      showToast("无可退余额");
      return;
    }
    const picked = await promptChoiceWithReason({
      title: "售后退款",
      message: `已完成预约可退余额 ¥${remainingYuan}。选择全额或部分退款（原路返回）。`,
      choices: [
        { value: "full", label: `全额退款（¥${remainingYuan}）` },
        { value: "partial", label: "部分退款（填写金额）" }
      ],
      confirmText: "发起退款",
      danger: true,
      showAmountWhen: "partial",
      maxAmount: remainingYuan,
      defaultAmount: remainingYuan,
      amountLabel: `退款金额（元，可退 ¥${remainingYuan}）`
    });
    if (!picked || !picked.choice) return;
    await withLoading("发起售后退款", async () => {
      const result = await callFunction("manageOperations", {
        action: "afterSaleRefundReservation",
        afterSaleRefund: true,
        id,
        adminNote: picked.reason,
        refundMode: picked.choice,
        refundAmount: picked.choice === "partial" ? picked.amount : remainingYuan
      });
      showToast(result.message || "售后退款已发起");
      if (result.warning) showToast(result.warning);
      await loadReservations();
    });
    return;
  }

  let adminNote = "";
  let refundMode = "";
  let refundAmount = null;

  if (status === "已取消") {
    if (!(await requireTypedConfirm("确认取消这条茶室预约？取消后时段释放。", id))) return;
    const paid = reservationPaid(row);
    if (paid) {
      const inWindow = reservationInAutoRefundWindow(row);
      const picked = await promptChoiceWithReason({
        title: "取消已支付预约",
        message: `请选择退款策略。用户自助规则：提前 ${advanceHours} 小时可全额退。当前${inWindow ? "仍在" : "已超出"}自动全额退窗口。可退余额 ¥${remainingYuan}。`,
        choices: [
          { value: "merchant", label: "店家原因 · 全额退款（推荐店家取消）" },
          { value: "full", label: `全额退款（¥${remainingYuan}）` },
          { value: "partial", label: "部分退款（填写金额）" },
          { value: "auto", label: `按规则（提前≥${advanceHours}h 才退）` },
          { value: "none", label: "不退款（政策外/违约）" }
        ],
        confirmText: "确认取消",
        danger: true,
        showAmountWhen: "partial",
        maxAmount: remainingYuan,
        defaultAmount: remainingYuan > 0 ? Math.min(remainingYuan, Math.round(remainingYuan / 2 * 100) / 100) : 0,
        amountLabel: `退款金额（元，可退 ¥${remainingYuan}）`
      });
      if (!picked || !picked.choice) return;
      refundMode = picked.choice;
      adminNote = picked.reason;
      if (picked.choice === "partial") {
        refundAmount = picked.amount;
      }
    } else {
      adminNote = await promptActionReason("取消未支付预约");
      if (!adminNote) return;
      refundMode = "none";
    }
  } else if (status === "未到店") {
    adminNote = await promptActionReason("标记未到店（预付款默认不退）");
    if (!adminNote) return;
  } else if (status === "已完成") {
    // 轻量确认即可
  } else if (status === "已确认") {
    adminNote = await promptActionReason("从异常待处理恢复为已确认");
    if (!adminNote) return;
  }

  await withLoading("更新预约状态", async () => {
    const payload = {
      action: "updateReservation",
      id,
      status,
      adminNote,
      refundMode
    };
    if (refundAmount != null) {
      payload.refundAmount = refundAmount;
    }
    const result = await callFunction("manageOperations", payload);
    showToast(result.message || "状态已更新");
    if (result.warning) showToast(result.warning);
    await loadReservations();
  });
}

function runReservationAction(action) {
  if (!selectedReservation.value || !action) return;
  if (action.key === "aftersale") {
    updateReservationRecord(selectedReservation.value._id, "__aftersale__", "aftersale");
    return;
  }
  updateReservationRecord(selectedReservation.value._id, action.status, action.key);
}

async function checkInSignup(signup, status) {
  if (!signup) return;
  await withLoading("核销报名", async () => {
    await callFunction("manageOperations", {
      action: "checkInSignup",
      id: signup._id,
      status
    });
    showToast(status === "已到场" ? "已标记到场" : "已标记未到场");
    await loadSignups();
  });
}

async function orderAction(action, order) {
  if (action === "cancel" && !(await requireTypedConfirm(`确认取消订单 ${order.orderNo || order._id}？`, order.orderNo || order._id))) return;
  if (action === "cancel" && !orderForm.cancelReason.trim()) {
    showToast("请填写取消订单原因");
    return;
  }
  if (action === "confirm" && !(await requireTypedConfirm(`确认接单 ${order.orderNo || order._id}？确认后进入履约，无需顾客在线支付。`, order.orderNo || order._id))) return;
  await withLoading("处理订单", async () => {
    const payload = { orderId: order._id, orderNo: order.orderNo };
    if (action === "confirm") {
      await callFunction("manageOperations", { action: "confirmManualOrder", ...payload });
    }
    if (action === "ship") {
      if (!orderForm.trackingNo.trim()) throw new Error("请填写快递单号");
      if (!orderForm.trackingCompany.trim()) throw new Error("请选择快递公司");
      const shipResult = await callFunction("manageOperations", {
        action: "markShipped",
        ...payload,
        trackingCompany: orderForm.trackingCompany.trim(),
        trackingNo: orderForm.trackingNo.trim()
      });
      orderForm.trackingCompany = "SF";
      orderForm.trackingNo = "";
      const wxMsg = shipResult && shipResult.wxShipping && shipResult.wxShipping.message;
      showToast(wxMsg || "订单已更新");
    } else if (action === "retryWxShipping") {
      const retryResult = await callFunction("manageOperations", {
        action: "retryWxShipping",
        ...payload
      });
      showToast((retryResult && retryResult.message) || "已重试微信发货同步");
    } else {
      if (action === "pickup") await callFunction("manageOperations", { action: "markPickupDone", ...payload });
      if (action === "prepareDone") await callFunction("manageOperations", { action: "markPreparingDone", ...payload });
      if (action === "cancel") await callFunction("manageOperations", { action: "cancelOrder", ...payload, reason: orderForm.cancelReason.trim() });
      showToast("订单已更新");
    }
    if (action === "cancel") orderForm.cancelReason = "";
    await loadOrders();
    await refreshSummary();
  });
}

function wxShippingStatusText(order) {
  if (!order) return "-";
  if (order.wxShippingUploaded) {
    return order.wxShippingSkipped ? "微信已发货（幂等）" : "已同步微信";
  }
  if (order.wxShippingError) {
    return `同步失败：${order.wxShippingError}`;
  }
  if (order.deliveryMethod === "shipping" && order.status === "待发货") {
    return "待发货后同步";
  }
  if ((order.deliveryMethod === "pickup" || order.deliveryMethod === "onsite") && order.payStatus === "paid") {
    return "待同步（支付成功应自动上传）";
  }
  if (order.payMode === "wechat" || order.transactionId) {
    return "未同步";
  }
  return "非微信支付，无需同步";
}

function protectCsvCell(value) {
  const text = String(value ?? "");
  const trimmed = text.trimStart();
  const safeNegativeNumber = /^-\d+(\.\d+)?$/.test(trimmed);
  if (/^[=+\-@]/.test(trimmed) && !safeNegativeNumber) {
    return `'${text}`;
  }
  return text;
}

function escapeCsv(value) {
  const text = protectCsvCell(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(filename, columns, rows) {
  const head = columns.map((item) => escapeCsv(item.label)).join(",");
  const body = rows.map((row) => columns.map((item) => escapeCsv(item.value(row))).join(",")).join("\n");
  const blob = new Blob([`\uFEFF${head}\n${body}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvFilename(name) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `hexu-${name}-${stamp}.csv`;
}

async function fetchExportRows({ action, rowsKey, label, payload = {} }) {
  if (!hasPermission("export.read")) {
    throw new Error("当前角色无权导出数据");
  }
  const exportReason = await promptActionReason(`导出${label} CSV`);
  if (!exportReason) return null;
  let rows = [];
  let page = 1;
  let pageCount = 1;
  do {
    const result = await callFunction("manageOperations", {
      action,
      ...payload,
      exportAll: true,
      exportReason,
      page,
      pageSize: EXPORT_PAGE_SIZE
    });
    const nextRows = result[rowsKey] || [];
    const meta = result.page || {};
    if (page === 1 && Number(meta.total || 0) > EXPORT_MAX_ROWS) {
      throw new Error(`当前筛选有 ${numberText(meta.total)} 条${label}，单次导出上限 ${numberText(EXPORT_MAX_ROWS)} 条，请先缩小筛选条件。`);
    }
    rows = rows.concat(nextRows);
    pageCount = Number(meta.pageCount) || 1;
    page += 1;
  } while (page <= pageCount && rows.length < EXPORT_MAX_ROWS);
  return rows;
}

async function exportOrders() {
  await withLoading("导出订单", async () => {
    const rows = await fetchExportRows({
      action: "listOrders",
      rowsKey: "orders",
      label: "订单",
      payload: orderListQueryPayload()
    });
    if (!rows) return;
    downloadCsv(csvFilename("orders"), [
      { label: "订单号", value: (item) => item.orderNo || item._id },
      { label: "微信支付单号", value: (item) => item.transactionId || "" },
      { label: "业务线", value: (item) => orderBizLabel(item) },
      { label: "履约方式", value: (item) => orderFulfillmentLabel(item) },
      { label: "桌号", value: (item) => item.tableNo || "" },
      { label: "状态", value: (item) => item.status || "" },
      { label: "支付方式", value: (item) => orderPayModeLabel(item) },
      { label: "支付状态", value: (item) => orderPayStatusLabel(item) },
      { label: "商品原价", value: (item) => money(item.subtotal ?? item.total) },
      { label: "会员折扣", value: (item) => money(item.memberDiscount || 0) },
      { label: "优惠券抵扣", value: (item) => money(item.couponDiscount || 0) },
      { label: "线上运费", value: (item) => money(item.shippingFee || 0) },
      { label: "实付金额", value: (item) => money(item.total) },
      { label: "已退金额", value: (item) => money(item.refundAmount || 0) },
      { label: "商品明细", value: (item) => formatOrderItemsCsv(item) },
      { label: "客户姓名", value: (item) => item.consignee || item.memberName || item.name || item.contactName || "" },
      { label: "手机号", value: (item) => item.phone || item.memberPhone || item.mobile || "" },
      { label: "会员卡号", value: (item) => item.memberCardNo || "" },
      { label: "微信发货同步", value: (item) => wxShippingStatusText(item) },
      { label: "下单时间", value: (item) => formatDate(item.createdAt) },
      { label: "支付时间", value: (item) => formatDate(item.paidAt) }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条订单`);
  });
}

async function exportRecharges() {
  await withLoading("导出充值记录", async () => {
    const rows = await fetchExportRows({
      action: "listRecharges",
      rowsKey: "recharges",
      label: "充值记录",
      payload: {
        status: filters.rechargeStatus,
        keyword: filters.rechargeKeyword
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("recharges"), [
      { label: "充值单号", value: (item) => item.orderNo || item.rechargeNo || item._id },
      { label: "微信支付单号", value: (item) => item.transactionId || "" },
      { label: "会员姓名", value: (item) => item.memberName || "" },
      { label: "手机号", value: (item) => item.memberPhone || "" },
      { label: "会员卡号", value: (item) => item.memberCardNo || "" },
      { label: "充值方案", value: (item) => item.planTitle || "" },
      { label: "充值本金(元)", value: (item) => money((item.principalFen || 0) / 100) },
      { label: "赠送金额(元)", value: (item) => money((item.bonusFen || 0) / 100) },
      { label: "实付金额(元)", value: (item) => money(rechargeAmountYuan(item)) },
      { label: "支付方式", value: (item) => rechargePayLabel(item) },
      { label: "状态", value: (item) => rechargeStatusLabel(item).text },
      { label: "微信发货同步", value: (item) => rechargeShippingLabel(item).text },
      { label: "支付时间", value: (item) => formatDate(item.paidAt) },
      { label: "创建时间", value: (item) => formatDate(item.createdAt) }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条充值记录`);
  });
}

async function exportWalletLedger() {
  await withLoading("导出会员余额流水", async () => {
    const rows = await fetchExportRows({
      action: "listWalletLedger",
      rowsKey: "entries",
      label: "会员余额明细",
      payload: {
        memberId: financeState.ledgerMemberId,
        type: financeState.ledgerType,
        keyword: financeState.ledgerKeyword,
        startDate: financeState.ledgerStartDate,
        endDate: financeState.ledgerEndDate
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("wallet-ledger"), [
      { label: "时间", value: (item) => formatDate(item.createdAt) },
      { label: "会员姓名", value: (item) => item.memberName || "" },
      { label: "手机号", value: (item) => item.memberPhone || "" },
      { label: "会员卡号", value: (item) => item.memberCardNo || "" },
      { label: "变动类型", value: (item) => item.typeLabel || item.type || "" },
      { label: "变动金额(元)", value: (item) => money(item.amountYuan) },
      { label: "本金变动(元)", value: (item) => money(item.principalYuan) },
      { label: "赠送变动(元)", value: (item) => money(item.bonusYuan) },
      { label: "变动后余额(元)", value: (item) => item.balanceAfterYuan == null ? "" : money(item.balanceAfterYuan) },
      { label: "关联单号", value: (item) => item.orderNo || "" },
      { label: "说明/商品", value: (item) => item.productSummary || item.reason || "" },
      { label: "操作人", value: (item) => item.adminName || "" }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条会员余额流水`);
  });
}

async function exportAfterSales() {
  await withLoading("导出售后", async () => {
    const rows = await fetchExportRows({
      action: "listAfterSales",
      rowsKey: "orders",
      label: "售后",
      payload: {
        status: filters.afterSaleStatus,
        keyword: filters.afterSaleKeyword
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("after-sales"), [
      { label: "订单号", value: (item) => item.orderNo || item._id },
      { label: "售后状态", value: (item) => item.afterSaleStatus || item.afterSale?.status || "" },
      { label: "订单状态", value: (item) => item.status || "" },
      { label: "退款金额", value: (item) => money(item.refundAmount || item.afterSale?.refundAmount || 0) },
      { label: "订单金额", value: (item) => money(item.total) },
      { label: "客户", value: (item) => item.name || item.contactName || item.consignee || "" },
      { label: "手机号", value: (item) => item.phone || item.mobile || "" },
      { label: "原因", value: (item) => item.afterSaleReason || item.afterSale?.reason || item.afterSaleNote || "" },
      { label: "创建时间", value: (item) => formatDate(item.createdAt) }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条售后`);
  });
}

async function exportReservations() {
  await withLoading("导出预约", async () => {
    const rows = await fetchExportRows({
      action: "listReservations",
      rowsKey: "reservations",
      label: "预约",
      payload: {
        status: filters.reservationStatus,
        keyword: filters.reservationKeyword
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("reservations"), [
      { label: "茶室", value: (item) => item.roomName || item.room || "" },
      { label: "客户", value: (item) => item.name || item.customerName || "" },
      { label: "手机号", value: (item) => item.phone || item.mobile || "" },
      { label: "日期", value: (item) => item.day || item.date || "" },
      { label: "时段", value: (item) => item.time || item.slot || "" },
      { label: "人数", value: (item) => item.people || item.count || "" },
      { label: "状态", value: (item) => item.status || "" }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条预约`);
  });
}

async function exportSignups() {
  await withLoading("导出报名", async () => {
    const rows = await fetchExportRows({
      action: "listSignups",
      rowsKey: "signups",
      label: "报名",
      payload: {
        status: filters.signupStatus,
        keyword: filters.signupKeyword
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("signups"), [
      { label: "活动", value: (item) => item.eventTitle || item.title || "" },
      { label: "客户", value: (item) => item.name || item.customerName || "" },
      { label: "手机号", value: (item) => item.phone || item.mobile || "" },
      { label: "日期", value: (item) => item.date || "" },
      { label: "时段", value: (item) => item.time || "" },
      { label: "状态", value: (item) => item.status || "" }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条报名`);
  });
}

async function exportCustomers() {
  await withLoading("导出会员", async () => {
    const rows = await fetchExportRows({
      action: "listCustomers",
      rowsKey: "customers",
      label: "会员",
      payload: {
        memberOnly: true,
        keyword: filters.customerKeyword
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("members"), [
      { label: "会员卡号", value: (item) => item.cardNo || "" },
      { label: "姓名", value: (item) => item.name || "" },
      { label: "手机号", value: (item) => item.phone || "" },
      { label: "等级", value: (item) => item.levelName || "" },
      { label: "储值余额", value: (item) => money(item.balance) },
      { label: "本金余额", value: (item) => money(item.principalBalance) },
      { label: "赠送余额", value: (item) => money(item.bonusBalance) },
      { label: "累计消费", value: (item) => money(customerSpend(item)) },
      { label: "订单数", value: (item) => item.orders || 0 },
      { label: "积分", value: (item) => item.points || 0 },
      { label: "加入时间", value: (item) => formatDate(item.joinedAt) },
      { label: "最近活跃", value: (item) => formatDate(customerLatestAt(item)) }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 位会员`);
  });
}

async function exportInventoryLogs() {
  await withLoading("导出库存流水", async () => {
    const rows = await fetchExportRows({
      action: "listInventoryLogs",
      rowsKey: "logs",
      label: "库存流水",
      payload: {
        keyword: filters.inventoryKeyword
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("inventory-logs"), [
      { label: "时间", value: (item) => formatDate(item.createdAt) },
      { label: "商品", value: (item) => item.itemName || item.itemId || "" },
      { label: "集合", value: (item) => item.collection || "" },
      { label: "类型", value: (item) => item.type || "" },
      { label: "数量", value: (item) => item.quantity || 0 },
      { label: "库存前", value: (item) => item.beforeStock ?? "" },
      { label: "库存后", value: (item) => item.afterStock ?? "" },
      { label: "订单号", value: (item) => item.orderNo || "" },
      { label: "操作人", value: (item) => item.operator || "" },
      { label: "备注", value: (item) => item.note || "" }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条库存流水`);
  });
}

async function exportAuditLogs() {
  await withLoading("导出审计日志", async () => {
    const rows = await fetchExportRows({
      action: "listAuditLogs",
      rowsKey: "logs",
      label: "审计日志",
      payload: {
        keyword: filters.auditKeyword
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("audit-logs"), [
      { label: "时间", value: (item) => formatDate(item.createdAt) },
      { label: "动作", value: (item) => item.action || "" },
      { label: "管理员", value: (item) => item.adminUid || item.adminOpenid || "" },
      { label: "摘要", value: (item) => auditSummary(item) },
      { label: "变更", value: (item) => auditChangeEntries(item).map((change) => `${change.field}: ${change.before} -> ${change.after}`).join("; ") },
      { label: "详情", value: (item) => JSON.stringify(item.detail || {}) }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条审计日志`);
  });
}

async function exportNotificationLogs() {
  await withLoading("导出通知日志", async () => {
    const rows = await fetchExportRows({
      action: "listNotificationLogs",
      rowsKey: "logs",
      label: "通知日志",
      payload: {
        keyword: filters.notificationKeyword
      }
    });
    if (!rows) return;
    downloadCsv(csvFilename("notification-logs"), [
      { label: "时间", value: (item) => formatDate(item.createdAt) },
      { label: "类型", value: (item) => item.kind || "" },
      { label: "状态", value: (item) => item.status || "" },
      { label: "模板", value: (item) => item.templateId || "" },
      { label: "OpenID", value: (item) => item.openid || "" },
      { label: "原因", value: (item) => item.reason || item.error || "" }
    ], rows);
    showToast(`已导出 ${numberText(rows.length)} 条通知日志`);
  });
}

async function loadContent() {
  await withLoading("读取内容", async () => {
    const result = await callFunction("manageOperations", {
      action: "listContent",
      type: state.contentType
    });
    state.contentItems = result.items || [];
    // 不自动打开编辑抽屉
  });
}

function resetContent() {
  Object.assign(forms.content, {
    key: `content-${Date.now()}`,
    type: "home_carousel",
    title: "",
    subtitle: "",
    summary: "",
    image: "",
    sort: 10,
    visible: true
  });
  state.selectedContentKey = forms.content.key;
  openDrawer("content");
}

function editContent(item) {
  if (!item) {
    resetContent();
    return;
  }
  state.selectedContentKey = item.key;
  Object.assign(forms.content, item);
  if (!CONTENT_TYPE_OPTIONS.some((opt) => opt.value === forms.content.type)) {
    forms.content.type = "home_carousel";
  }
  openDrawer("content");
}

async function saveContent() {
  try {
    assertText(forms.content.key, "请填写内容 Key");
    assertText(forms.content.title, "请填写内容标题");
    assertText(forms.content.type, "请选择内容类型");
    if (!isUrlish(forms.content.image)) throw new Error("图片地址必须是 cloud://、http(s) 或 /assets/");
  } catch (error) {
    showToast(error.message);
    return;
  }
  await withLoading("保存内容", async () => {
    await callFunction("manageOperations", { action: "saveContent", data: { ...forms.content } });
    showToast("内容已保存");
    await loadContent();
  });
}

async function deleteContent(item) {
  if (!(await requireTypedConfirm(`确认停用内容 ${item.title || item.key}？`, item.key))) return;
  await withLoading("停用内容", async () => {
    await callFunction("manageOperations", { action: "deleteContent", key: item.key });
    showToast("内容已停用");
    await loadContent();
  });
}

async function loadAnalytics() {
  await withLoading("读取统计", async () => {
    const result = await callFunction("manageOperations", {
      action: "getAnalytics",
      rangeDays: analyticsRangeDays.value
    });
    state.analytics = result.analytics || {};
  });
}

async function loadSettings() {
  await withLoading("读取设置", async () => {
    const result = await callFunction("manageOperations", { action: "getSettings" });
    state.settings = result.settings || {};
  });
  await loadRoomInfo();
  // 静默拉取微信「发货信息管理」接入状态，不阻塞设置表单
  state.wxShippingStatus = null;
  callFunction("manageOperations", { action: "getWxShippingStatus" })
    .then((result) => {
      state.wxShippingStatus = (result && result.status) || null;
    })
    .catch(() => {});
  // 静默拉取已生成的桌码，不阻塞设置表单
  loadTableQrs();
  // 静默拉取会员储值档位，不阻塞设置表单
  callFunction("manageOperations", { action: "listMembershipPlans" })
    .then((result) => {
      state.rechargePlans = (result && result.plans) || [];
    })
    .catch(() => {});
}

async function saveSettings() {
  if (!isPhone(state.settings.phone)) {
    showToast("电话格式不正确");
    return;
  }
  if (!isNonNegativeNumber(state.settings.reservationCancelAdvanceHours) || Number(state.settings.reservationCancelAdvanceHours) < 1 || Number(state.settings.reservationCancelAdvanceHours) > 168) {
    showToast("取消提前小时须在 1–168 之间");
    return;
  }
  if (!isNonNegativeNumber(state.settings.reservationLockMinutes) || Number(state.settings.reservationLockMinutes) < 1 || Number(state.settings.reservationLockMinutes) > 120) {
    showToast("待支付锁单分钟须在 1–120 之间");
    return;
  }
  if (
    state.settings.reservationAutoCompleteGraceMinutes !== "" &&
    state.settings.reservationAutoCompleteGraceMinutes != null &&
    (!isNonNegativeNumber(state.settings.reservationAutoCompleteGraceMinutes) ||
      Number(state.settings.reservationAutoCompleteGraceMinutes) > 1440)
  ) {
    showToast("自动完成宽限分钟须在 0–1440 之间");
    return;
  }
  const bookingNums = [
    ["bookingMinDurationMinutes", 30, 480, "最短时长"],
    ["bookingSlotStepMinutes", 15, 60, "时段步长"],
    ["bookingMaxPeople", 1, 30, "人数上限"],
    ["bookingDayBasePrice", 0, undefined, "日间基础价"],
    ["bookingEveningBasePrice", 0, undefined, "晚间基础价"],
    ["bookingHalfHourPrice", 0, undefined, "加时单价"]
  ];
  for (const [field, min, max, label] of bookingNums) {
    const raw = state.settings[field];
    if (raw === "" || raw == null) continue;
    if (!isNonNegativeNumber(raw)) {
      showToast(`${label}须为数字`);
      return;
    }
    const n = Number(raw);
    if (n < min || (max != null && n > max)) {
      showToast(`${label}超出范围`);
      return;
    }
  }
  if (!isNonNegativeNumber(state.settings.memberPointRate)) {
    showToast("积分倍率不能为负数");
    return;
  }
  const levelMinSpends = [
    Number(state.settings.levelOneMinSpend),
    Number(state.settings.levelTwoMinSpend),
    Number(state.settings.levelThreeMinSpend)
  ];
  if (levelMinSpends.some((value) => !Number.isFinite(value) || value < 0)) {
    showToast("会员门槛必须是非负数字");
    return;
  }
  if (levelMinSpends[1] < levelMinSpends[0] || levelMinSpends[2] < levelMinSpends[1]) {
    showToast("会员等级门槛需按一档、二档、三档递增");
    return;
  }
  const discountRates = [
    state.settings.levelOneDiscountRate,
    state.settings.levelTwoDiscountRate,
    state.settings.levelThreeDiscountRate
  ];
  if (discountRates.some((rate) => !isDiscountRate(rate))) {
    showToast("会员折扣需在 0.01 到 1 之间");
    return;
  }
  const discountNumbers = discountRates.map(Number);
  if (discountNumbers[1] > discountNumbers[0] || discountNumbers[2] > discountNumbers[1]) {
    showToast("高等级会员折扣率不能高于低等级会员");
    return;
  }
  const noticePages = [
    state.settings.orderPaidPage,
    state.settings.orderShippedPage,
    state.settings.wxShippingJumpPath,
    state.settings.reservationNoticePage,
    state.settings.eventNoticePage
  ];
  if (noticePages.some((page) => !isSafePagePath(page))) {
    showToast("通知跳转页格式不安全");
    return;
  }
  const reason = await promptActionReason("保存系统设置");
  if (!reason) return;
  await withLoading("保存设置", async () => {
    await callFunction("manageOperations", { action: "updateSettings", data: state.settings, reason });
    showToast("设置已保存");
  });
}

/** 读取单间茶室信息（rooms 集合第一条）；同时刷新排期看板行数据 */
async function loadRoomInfo() {
  const items = await fetchRoomResources();
  state.roomResources = items;
  const room = items[0] || null;
  if (room) {
    Object.assign(state.roomForm, {
      id: String(room.id || ""),
      name: String(room.name || room.title || ""),
      image: String(room.image || room.thumb || ""),
      thumb: String(room.thumb || room.image || ""),
      capacity: String(room.capacity || ""),
      floor: String(room.floor || ""),
      status: String(room.status || "可预定"),
      visible: room.visible !== false
    });
  } else {
    Object.assign(state.roomForm, {
      id: "",
      name: "",
      image: "",
      thumb: "",
      capacity: "",
      floor: "",
      status: "可预定",
      visible: true
    });
  }
}

/** 保存单间茶室信息：写回 rooms 集合第一条文档，小程序与排期看板照常读取 */
async function saveRoomInfo() {
  const name = String(state.roomForm.name || "").trim();
  if (!name) {
    showToast("请填写茶室名称");
    return;
  }
  const reason = await promptActionReason("保存茶室信息");
  if (!reason) return;
  await withLoading("保存茶室信息", async () => {
    const roomId = state.roomForm.id || `rooms-${Date.now()}`;
    const data = {
      id: roomId,
      name,
      image: String(state.roomForm.image || "").trim(),
      thumb: String(state.roomForm.thumb || "").trim(),
      capacity: String(state.roomForm.capacity || "").trim(),
      floor: String(state.roomForm.floor || "").trim(),
      status: state.roomForm.visible ? "可预定" : "暂停预约",
      visible: state.roomForm.visible,
      sort: 1
    };
    await callFunction("manageCatalog", {
      action: state.roomForm.id ? "update" : "create",
      collection: "rooms",
      id: roomId,
      data,
      reason
    });
    state.roomForm.id = roomId;
    await loadRoomInfo();
    showToast("茶室信息已保存");
  });
}

function openRechargePlanForm() {
  state.rechargePlanForm = { id: "", title: "", description: "", principalYuan: "", bonusYuan: "", sortOrder: String((state.rechargePlans.length + 1) * 1), enabled: true };
  state.rechargePlanEditing = true;
}

function editRechargePlan(plan) {
  state.rechargePlanForm = {
    id: plan.id,
    title: plan.title || "",
    description: plan.description || "",
    principalYuan: String(Number(plan.principalYuan) || ""),
    bonusYuan: String(Number(plan.bonusYuan) || ""),
    sortOrder: String(Number(plan.sortOrder) || ""),
    enabled: plan.enabled !== false
  };
  state.rechargePlanEditing = true;
}

async function saveRechargePlan() {
  const form = state.rechargePlanForm;
  const principalYuan = Number(form.principalYuan);
  const bonusYuan = Number(form.bonusYuan);
  const title = String(form.title || "").trim();
  if (!title) {
    showToast("请填写档位名称");
    return;
  }
  if (!Number.isFinite(principalYuan) || principalYuan <= 0) {
    showToast("充值金额必须大于 0");
    return;
  }
  if (!Number.isFinite(bonusYuan) || bonusYuan < 0) {
    showToast("赠送金额不能小于 0");
    return;
  }
  const reason = await promptActionReason(form.id ? "保存充值档位" : "新增充值档位");
  if (!reason) return;
  state.rechargePlanSaving = true;
  try {
    await withLoading("保存充值档位", async () => {
      const result = await callFunction("manageOperations", {
        action: "saveMembershipPlan",
        data: {
          id: form.id || undefined,
          title,
          description: String(form.description || "").trim(),
          principalYuan,
          bonusYuan,
          sortOrder: Number(form.sortOrder),
          enabled: form.enabled !== false
        },
        reason
      });
      if (result && result.ok === false) {
        throw new Error(result.message || "保存失败");
      }
      await reloadRechargePlans();
    });
    state.rechargePlanEditing = false;
    showToast("档位已保存");
  } catch (error) {
    showToast((error && error.message) || "保存失败");
  } finally {
    state.rechargePlanSaving = false;
  }
}

async function removeRechargePlan(plan) {
  if (!plan || !plan.id) return;
  const reason = await promptActionReason(`停用充值档位 ${plan.title || plan.id}`);
  if (!reason) return;
  await withLoading("停用档位", async () => {
    const result = await callFunction("manageOperations", {
      action: "removeMembershipPlan",
      data: { id: plan.id },
      reason
    });
    if (result && result.ok === false) {
      throw new Error(result.message || "停用失败");
    }
    await reloadRechargePlans();
  });
  showToast("档位已停用");
}

async function reloadRechargePlans() {
  const result = await callFunction("manageOperations", { action: "listMembershipPlans" });
  state.rechargePlans = (result && result.plans) || [];
}

/** 读取微信「发货信息管理」接入状态（开通、交易结算确认、跳转路径同步状态） */
async function refreshWxShippingStatus() {
  await withLoading("读取微信发货信息状态", async () => {
    const result = await callFunction("manageOperations", { action: "getWxShippingStatus" });
    state.wxShippingStatus = (result && result.status) || null;
  });
}

/** 将「订单发货通知」跳转路径同步到微信（set_msg_jump_path） */
async function syncWxShippingJumpPath() {
  const path = String(state.settings.wxShippingJumpPath || "").trim().replace(/^\/+/, "");
  if (!path || !/^[a-zA-Z0-9_/.-]+$/.test(path)) {
    showToast("请填写合法的小程序页面路径");
    return;
  }
  const reason = await promptActionReason("同步微信发货通知跳转路径");
  if (!reason) return;
  await withLoading("同步到微信", async () => {
    const result = await callFunction("manageOperations", {
      action: "setWxShippingJumpPath",
      path,
      reason
    });
    if (result && result.ok === false) {
      throw new Error(result.message || "同步失败");
    }
    showToast(result && result.message ? result.message : "已同步到微信");
    state.settings.wxShippingJumpPath = path;
    await refreshWxShippingStatus();
  });
}

/** 加载已生成的桌码（预览图经云函数合成桌号标签，避免 CDN 跨域/透明底问题） */
async function loadTableQrs() {  try {
    const result = await callFunction("manageOperations", { action: "listTableQrs" });
    const qrs = (result && result.qrs) || [];
    state.tableQrs = qrs;
    // 静默为每张码生成带桌号的合成预览图（4 张以内，失败不影响列表）
    qrs.forEach((qr) => {
      if (!qr.fileID || qr.previewUrl) {
        return;
      }
      callFunction("manageOperations", {
        action: "downloadTableQrFile",
        data: { fileID: qr.fileID, tableNo: qr.tableNo }
      }).then((res) => {
        if (!res || res.ok === false) {
          return;
        }
        return composeTableQrImage(res.base64, qr.tableNo).then((dataUrl) => {
          const target = state.tableQrs.find((item) => item.tableNo === qr.tableNo);
          if (target) {
            target.previewUrl = dataUrl;
          }
        });
      }).catch(() => {});
    });
  } catch (error) {
    state.tableQrs = [];
  }
}

/** 生成桌面扫码点单小程序码（01-04；需小程序已发布上线） */
async function generateTableQrs() {
  const reason = await promptActionReason("生成桌面扫码点单小程序码");
  if (!reason) return;
  await withLoading("生成桌码", async () => {
    const result = await callFunction("manageOperations", {
      action: "generateTableQr",
      tables: ["01", "02", "03", "04"],
      reason
    });
    if (result && result.ok === false) {
      throw new Error(result.message || "生成失败");
    }
    const parts = [];
    if (result.results && result.results.length) parts.push(`成功 ${result.results.length} 个`);
    if (result.errors && result.errors.length) parts.push(`失败 ${result.errors.length} 个`);
    showToast(parts.join("，") || "已完成");
    if (result.errors && result.errors.length) {
      // 部分失败时把详情挂到控制台，避免打断 toast
      console.warn("[tableQr] errors:", result.errors);
    }
    await loadTableQrs();
  });
}

/** 单桌重新生成 */
async function regenerateTableQr(tableNo) {
  const reason = await promptActionReason(`重新生成 ${tableNo} 号桌桌码`);
  if (!reason) return;
  await withLoading("重新生成", async () => {
    const result = await callFunction("manageOperations", {
      action: "generateTableQr",
      tables: [tableNo],
      reason
    });
    if (result && result.ok === false) {
      throw new Error(result.message || "生成失败");
    }
    const err = result.errors && result.errors.length ? result.errors.join(";") : "";
    showToast(err ? `失败：${err}` : `${tableNo} 号桌码已更新`);
    await loadTableQrs();
  });
}

/**
 * 把微信小程序码 + 桌号标签合成为一张可打印的 PNG（dataURL）。
 * 原码图是透明底纯码，叠加米纸底与「xx 号桌」文字后打印即用。
 */
function composeTableQrImage(base64, tableNo) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const qrSize = Math.max(320, Math.round(img.naturalWidth || 430));
        const labelHeight = Math.round(qrSize * 0.2);
        const canvas = document.createElement("canvas");
        canvas.width = qrSize;
        canvas.height = qrSize + labelHeight;
        const ctx = canvas.getContext("2d");
        // 米纸底与后台卡片保持一致，透明码图打印时也有稳定底色。
        ctx.fillStyle = "#f4ebdd";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, qrSize, qrSize);
        // 底部桌号标签，颜色与小程序码 line_color 一致（墨绿）
        ctx.fillStyle = "#173b2a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `600 ${Math.round(qrSize * 0.1)}px "Songti SC", "STSong", "Noto Serif CJK SC", serif`;
        ctx.fillText(`${tableNo} 号桌`, qrSize / 2, qrSize + labelHeight / 2);
        resolve(canvas.toDataURL("image/png"));
      } catch (error) {
        reject(error);
      }
    };
    img.onerror = () => reject(new Error("码图解析失败"));
    img.src = `data:image/png;base64,${base64}`;
  });
}

/** 下载桌码图片到本地（经云函数读文件返回 base64，合成桌号标签后下载） */
async function downloadTableQr(qr) {
  if (!qr || (!qr.fileID && !qr.url)) {
    showToast("桌码尚未生成");
    return;
  }
  try {
    const result = await callFunction("manageOperations", {
      action: "downloadTableQrFile",
      data: { fileID: qr.fileID || "", tableNo: qr.tableNo }
    });
    if (!result || result.ok === false) {
      throw new Error((result && result.message) || "下载失败");
    }
    const dataUrl = await composeTableQrImage(result.base64, qr.tableNo);
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = result.fileName || `禾煦桌码-${qr.tableNo}.png`;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (error) {
    console.warn("[tableQr] download error:", error);
    showToast((error && error.message) || "下载失败，可右键图片另存");
  }
}

/** 朋友分享码：生成/刷新（scene=share → 首页） */
async function loadShareQr(force = false) {
  if (state.shareQr && !force) {
    return;
  }
  await withLoading("生成分享码", async () => {
    const result = await callFunction("manageOperations", { action: "getShareQr" });
    if (!result || result.ok === false) {
      throw new Error((result && result.message) || "分享码生成失败");
    }
    state.shareQr = result;
  });
}

/** 下载分享码（走云函数 base64，绕开云存储 CORS） */
async function downloadShareQr() {
  const qr = state.shareQr;
  if (!qr || !qr.fileID) {
    showToast("分享码尚未生成");
    return;
  }
  try {
    const result = await callFunction("manageOperations", {
      action: "downloadShareQrFile",
      data: { fileID: qr.fileID }
    });
    if (!result || result.ok === false) {
      throw new Error((result && result.message) || "下载失败");
    }
    const link = document.createElement("a");
    link.href = `data:image/png;base64,${result.base64}`;
    link.download = result.fileName || "禾煦朋友分享码.png";
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (error) {
    console.warn("[shareQr] download error:", error);
    showToast((error && error.message) || "下载失败，可右键图片另存");
  }
}

/** 桌码列表（默认 01-04，合并已生成的） */
const tableQrList = computed(() => {
  const DEFAULT = ["01", "02", "03", "04"];
  const map = {};
  (state.tableQrs || []).forEach((q) => {
    map[q.tableNo] = q;
  });
  return DEFAULT.map((no) => map[no] || { tableNo: no, url: "", fileID: "" });
});

function pageKeyForTab(tab) {
  return tab === "inventory" ? "inventory" : tab;
}

function applyKeywordToTab(tab, keyword) {
  if (tab === "orders") filters.orderKeyword = keyword;
  if (tab === "afterSales") filters.afterSaleKeyword = keyword;
  if (tab === "inventory") filters.inventoryKeyword = keyword;
  if (tab === "reservations") filters.reservationKeyword = keyword;
  if (tab === "signups") filters.signupKeyword = keyword;
  if (tab === "customers") filters.customerKeyword = keyword;
  if (tab === "recharges") filters.rechargeKeyword = keyword;
  if (tab === "catalog") filters.catalog = keyword;
  if (tab === "audit") filters.auditKeyword = keyword;
  if (tab === "notifications") filters.notificationKeyword = keyword;
}

function selectRecordFromSearch(tab, id) {
  if (!id) return;
  if (tab === "orders") {
    const order = state.orders.find((item) => item._id === id);
    if (order) selectOrder(order);
  }
  if (tab === "afterSales") {
    const row = state.afterSales.find((item) => item._id === id);
    if (row) selectAfterSale(row);
  }
  if (tab === "reservations") {
    const row = state.reservations.find((item) => item._id === id);
    if (row) selectReservation(row);
  }
  if (tab === "signups") {
    const row = state.signups.find((item) => item._id === id);
    if (row) selectSignup(row);
  }
  if (tab === "customers") {
    const row = state.customers.find((item) => item.id === id);
    if (row) selectCustomer(row);
  }
  if (tab === "audit") {
    const row = state.auditLogs.find((item) => item._id === id);
    if (row) selectAuditLog(row);
  }
}

async function openSearchResult(group, item) {
  const keyword = item.keyword || filters.global.trim();
  if (!group?.tab || !canAccessTab(group.tab)) {
    showToast("当前角色无权访问该模块");
    return;
  }
  applyKeywordToTab(group.tab, keyword);
  resetPage(pageKeyForTab(group.tab));
  state.searchOpen = false;
  state.activeTab = group.tab;
  await loadActiveTab();
  selectRecordFromSearch(group.tab, item.id);
}

async function runGlobalSearch() {
  const keyword = filters.global.trim();
  if (!keyword) {
    state.searchOpen = false;
    state.searchResults = [];
    state.searchMessage = "";
    return;
  }
  state.searchOpen = true;
  state.searching = true;
  state.searchMessage = "";
  try {
    const result = await callFunction("manageOperations", { action: "globalSearch", keyword });
    state.searchResults = result.groups || [];
    state.searchMessage = result.message || (state.searchResults.length ? "" : "没有找到匹配记录");
  } catch (error) {
    state.searchResults = [];
    state.searchMessage = error.message || "搜索失败";
  } finally {
    state.searching = false;
  }
}

function closeSearch() {
  state.searchOpen = false;
}

function loadSavedViews() {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SAVED_VIEWS_KEY) || "{}");
    state.savedViews = parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    state.savedViews = {};
  }
}

function persistSavedViews() {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(state.savedViews));
  } catch (error) {
    showToast("常用视图保存失败，浏览器可能禁用了本地存储");
  }
}

function snapshotActiveFilters(tab = state.activeTab) {
  if (tab === "catalog") return { collection: state.collection, keyword: filters.catalog.trim() };
  if (tab === "orders") {
    return {
      bizType: filters.orderBizType,
      queue: filters.orderQueue || "todo",
      status: filters.orderStatus,
      keyword: filters.orderKeyword.trim()
    };
  }
  if (tab === "afterSales") return { status: filters.afterSaleStatus, keyword: filters.afterSaleKeyword.trim() };
  if (tab === "inventory") return { keyword: filters.inventoryKeyword.trim() };
  if (tab === "reservations") return { date: state.reservationCalendarDate, status: filters.reservationStatus, keyword: filters.reservationKeyword.trim() };
  if (tab === "signups") return { status: filters.signupStatus, keyword: filters.signupKeyword.trim() };
  if (tab === "customers") return { keyword: filters.customerKeyword.trim() };
  if (tab === "recharges") return { status: filters.rechargeStatus, keyword: filters.rechargeKeyword.trim() };
  if (tab === "content") return { type: state.contentType };
  if (tab === "audit") return { keyword: filters.auditKeyword.trim() };
  if (tab === "notifications") return { keyword: filters.notificationKeyword.trim() };
  return {};
}

function savedViewDefaultName() {
  if (activeFilterLabels.value.length) {
    return activeFilterLabels.value.map((item) => `${item.label}${item.value}`).join("、").slice(0, 24);
  }
  return `${currentTitle.value[0]}全部`;
}

async function saveCurrentView() {
  if (!canSaveActiveView.value) return;
  const name = await promptTextValue("保存常用视图", "把当前筛选条件保存到本浏览器，后续可一键恢复。", savedViewDefaultName());
  if (!name) return;
  const tab = state.activeTab;
  const view = {
    id: `${Date.now()}`,
    tab,
    name: String(name).slice(0, 24),
    snapshot: snapshotActiveFilters(tab),
    createdAt: new Date().toISOString()
  };
  const existing = state.savedViews[tab] || [];
  state.savedViews = {
    ...state.savedViews,
    [tab]: [view, ...existing.filter((item) => item.name !== view.name)].slice(0, 6)
  };
  persistSavedViews();
  showToast("常用视图已保存");
}

async function applySavedView(view) {
  if (!view?.tab || !canAccessTab(view.tab)) {
    showToast("当前角色无权访问该视图");
    return;
  }
  const snapshot = view.snapshot || {};
  state.activeTab = view.tab;
  if (view.tab === "catalog") {
    state.collection = snapshot.collection || state.collection;
    filters.catalog = snapshot.keyword || "";
  }
  if (view.tab === "orders") {
    filters.orderBizType = snapshot.bizType || "";
    filters.orderQueue = snapshot.queue === "all" ? "all" : "todo";
    filters.orderStatus = snapshot.status || "";
    filters.orderKeyword = snapshot.keyword || "";
    if (filters.orderQueue === "todo") filters.orderStatus = "";
  }
  if (view.tab === "afterSales") {
    filters.afterSaleStatus = snapshot.status || "";
    filters.afterSaleKeyword = snapshot.keyword || "";
  }
  if (view.tab === "inventory") filters.inventoryKeyword = snapshot.keyword || "";
  if (view.tab === "reservations") {
    state.reservationCalendarDate = snapshot.date || state.reservationCalendarDate;
    filters.reservationStatus = snapshot.status || "";
    filters.reservationKeyword = snapshot.keyword || "";
  }
  if (view.tab === "signups") {
    filters.signupStatus = snapshot.status || "";
    filters.signupKeyword = snapshot.keyword || "";
  }
  if (view.tab === "customers") filters.customerKeyword = snapshot.keyword || "";
  if (view.tab === "recharges") {
    filters.rechargeStatus = snapshot.status || "";
    filters.rechargeKeyword = snapshot.keyword || "";
  }
  if (view.tab === "content") state.contentType = snapshot.type || "home_carousel";
  if (view.tab === "audit") filters.auditKeyword = snapshot.keyword || "";
  if (view.tab === "notifications") filters.notificationKeyword = snapshot.keyword || "";
  resetPage(pageKeyForTab(view.tab));
  await loadActiveTab();
}

function deleteSavedView(view) {
  const tab = view?.tab || state.activeTab;
  const existing = state.savedViews[tab] || [];
  state.savedViews = {
    ...state.savedViews,
    [tab]: existing.filter((item) => item.id !== view.id)
  };
  persistSavedViews();
}

function clearActiveFilters() {
  if (state.activeTab === "catalog") {
    filters.catalog = "";
    filters.catalogShelf = "";
    filters.catalogCategory = "";
    filters.catalogFlag = "";
  }
  if (state.activeTab === "orders") {
    filters.orderBizType = "";
    filters.orderQueue = "todo";
    filters.orderStatus = "";
    filters.orderKeyword = "";
  }
  if (state.activeTab === "afterSales") {
    filters.afterSaleStatus = "";
    filters.afterSaleKeyword = "";
  }
  if (state.activeTab === "inventory") filters.inventoryKeyword = "";
  if (state.activeTab === "reservations") {
    filters.reservationStatus = "";
    filters.reservationKeyword = "";
  }
  if (state.activeTab === "signups") {
    filters.signupStatus = "";
    filters.signupKeyword = "";
  }
  if (state.activeTab === "customers") filters.customerKeyword = "";
  if (state.activeTab === "recharges") {
    filters.rechargeStatus = "";
    filters.rechargeKeyword = "";
  }
  if (state.activeTab === "content") state.contentType = "home_carousel";
  if (state.activeTab === "audit") filters.auditKeyword = "";
  if (state.activeTab === "notifications") filters.notificationKeyword = "";
  resetPage(pageKeyForTab(state.activeTab));
  loadActiveTab();
}

function emptyTitle(tab = state.activeTab) {
  if (hasClearableFilters.value) return "没有匹配当前筛选";
  return {
    catalog: "暂无商品资料",
    orders: filters.orderQueue === "todo"
      ? (state.orderListMeta?.allTotal > 0 ? "当前没有待办订单" : "暂无订单")
      : "暂无订单",
    afterSales: "暂无售后记录",
    inventory: "暂无库存流水",
    reservations: "当日暂无预约",
    signups: "暂无活动报名",
    customers: "暂无用户记录",
    content: "暂无运营内容",
    audit: "暂无审计日志",
    notifications: "暂无订阅消息日志"
  }[tab] || "暂无数据";
}

function emptyHint(tab = state.activeTab) {
  if (hasClearableFilters.value) return "当前条件过窄，可以清除筛选后重新查看。";
  return {
    catalog: "在右侧保存资料后会同步写入前台可用数据。",
    orders: filters.orderQueue === "todo"
      ? (state.orderListMeta?.allTotal > 0
        ? `库中还有 ${state.orderListMeta.allTotal} 笔订单（多为已完成/已取消），不在待办里。点下方「查看全部订单」。`
        : "没有需要立刻处理的单。支付成功后的堂饮/待发货/待自提会出现在这里。")
      : "新订单支付或提交后会出现在这里。",
    afterSales: "订单转入售后后，可在这里处理退款状态闭环。",
    inventory: "订单锁定、支付扣减、取消释放和人工调整会自动沉淀流水。",
    reservations: "可切换日期，或检查小程序是否已有支付/提交。茶室信息与计价在「设置管理」配置。",
    signups: "活动报名、到场和未到场核销会集中展示。",
    customers: "有订单、预约或报名后会自动形成用户画像。",
    content: "新建轮播后会同步给小程序首页首屏。",
    audit: "后台关键操作会自动记录到这里。",
    notifications: "订阅消息发送、跳过和失败都会写入日志。"
  }[tab] || "暂无可展示记录。";
}

function emptyActionLabel(tab = state.activeTab) {
  if (tab === "orders" && filters.orderQueue === "todo" && Number(state.orderListMeta?.allTotal || 0) > 0) {
    return "查看全部订单";
  }
  if (hasClearableFilters.value) return "清除筛选";
  const labels = {
    catalog: hasPermission("catalog.write") ? "新建" : "刷新资料",
    content: hasPermission("content.write") ? "新建轮播" : "刷新内容",
    system: "重新检查"
  };
  return labels[tab] || "刷新记录";
}

function handleEmptyAction(tab = state.activeTab) {
  if (tab === "orders" && filters.orderQueue === "todo" && Number(state.orderListMeta?.allTotal || 0) > 0) {
    setOrderQueue("all");
    return;
  }
  if (hasClearableFilters.value) {
    clearActiveFilters();
    return;
  }
  if (tab === "catalog" && hasPermission("catalog.write")) {
    resetCatalog();
    return;
  }
  if (tab === "content" && hasPermission("content.write")) {
    resetContent();
    return;
  }
  if (tab === "system") {
    loadSystemStatus();
    return;
  }
  loadActiveTab();
}

function setRuntimeError(error) {
  const message = error?.reason?.message || error?.message || error?.error?.message || String(error || "");
  state.runtimeError = message || "后台运行异常";
}

function focusGlobalSearch() {
  if (state.view !== "dashboard" || accessBlocked.value) return;
  globalSearchInput.value?.focus();
  state.searchOpen = !!(state.searchResults.length || state.searchMessage);
}

function setupRuntimeGuards() {
  if (typeof window === "undefined") return;
  const onError = (event) => setRuntimeError(event);
  const onUnhandledRejection = (event) => setRuntimeError(event);
  const onOnline = () => {
    state.online = true;
  };
  const onOffline = () => {
    state.online = false;
  };
  const onKeydown = (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      focusGlobalSearch();
    }
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onUnhandledRejection);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  window.addEventListener("keydown", onKeydown);
  cleanupRuntimeGuards = () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("keydown", onKeydown);
  };
}

onMounted(async () => {
  try {
    quickShip.pendingOrderNo = readQuickShipParam();
    setupRuntimeGuards();
    setupOrderBroadcastRuntime();
    loadSavedViews();
    initCloud();
    setCurrentUser(await getSessionUser());
    state.ready = true;
    if (state.user) await enterDashboard();
  } catch (error) {
    state.loginError = error.message || "后台初始化失败";
    state.ready = true;
  }
});

onBeforeUnmount(() => {
  cleanupRuntimeGuards?.();
  cleanupOrderBroadcastRuntime?.();
  const audioContext = broadcastAudioContext;
  stopOrderBroadcast({ silent: true }).finally(() => {
    if (audioContext?.state !== "closed") audioContext?.close().catch(() => {});
  });
});
</script>

<template>
  <main class="app-shell">
    <section v-if="state.view === 'login'" class="login-screen">
      <div class="login-art">
        <div class="brand-block">
          <span>禾 煦</span>
          <strong>HEXU TEA</strong>
        </div>
        <div class="ink-copy">
          <p>经营后台</p>
          <h1>茶事空间的秩序、审美与数据在此合一。</h1>
        </div>
      </div>
      <form class="login-card" @submit.prevent="signIn">
        <span class="section-kicker">经营后台</span>
        <h2>管理员登录</h2>
        <p v-if="quickShip.pendingOrderNo" class="quick-ship-login-hint">登录后自动打开订单 {{ quickShip.pendingOrderNo }} 快捷录单号</p>
        <label>
          <span>账号</span>
          <input v-model="loginForm.username" autocomplete="username" required>
        </label>
        <label>
          <span>密码</span>
          <input v-model="loginForm.password" type="password" autocomplete="current-password" required>
        </label>
        <button class="primary-action" :disabled="!!state.loading" type="submit">
          {{ state.loading || "进入后台" }}
        </button>
        <p class="form-error">{{ state.loginError }}</p>
      </form>
    </section>

    <section v-else class="admin-layout" :class="{ 'nav-open': state.navOpen }">
      <div
        v-if="state.navOpen"
        class="nav-mask"
        aria-hidden="true"
        @click="closeNav"
      ></div>
      <aside class="sidebar">
        <div class="logo-stack">
          <div class="logo-stack-main">
            <span>禾 煦</span>
            <strong>HEXU TEA</strong>
          </div>
          <button class="mobile-nav-close" type="button" aria-label="关闭菜单" @click="closeNav">
            <X :size="20" :stroke-width="1.8" />
          </button>
        </div>
        <nav class="nav-list">
          <div v-for="group in visibleNavGroups" :key="group.label" class="nav-group">
            <p class="nav-group-title">{{ group.label }}</p>
            <button
              v-for="item in group.items"
              :key="item.key"
              :class="{ active: state.activeTab === item.key }"
              :aria-current="state.activeTab === item.key ? 'page' : undefined"
              type="button"
              @click="switchTab(item.key)"
            >
              <span><component :is="item.icon" :size="18" :stroke-width="1.8" /></span>
              {{ item.label }}
            </button>
          </div>
        </nav>
        <div class="sidebar-scene" aria-hidden="true"></div>
        <div class="sidebar-user">
          <span>{{ currentUser }}</span>
          <em>{{ currentRoleName }}</em>
          <button type="button" @click="logout">退出</button>
        </div>
      </aside>

      <section v-if="accessBlocked" class="workspace access-workspace">
        <div class="access-block">
          <span class="section-kicker">身份验证</span>
          <h1>{{ accessBlockTitle }}</h1>
          <p>{{ accessBlockHint }}</p>
          <div class="access-facts">
            <span>账号 <strong>{{ currentUser }}</strong></span>
            <span>角色 <strong>{{ currentRoleName }}</strong></span>
          </div>
          <button class="secondary-action" type="button" @click="logout">退出并重新登录</button>
        </div>
      </section>

      <section v-else class="workspace" :aria-busy="!!state.loading">
        <header class="mobile-chrome">
          <button class="mobile-nav-toggle" type="button" aria-label="打开菜单" @click="toggleNav">
            <Menu :size="20" :stroke-width="1.8" />
          </button>
          <div class="mobile-chrome-title">
            <strong>禾煦</strong>
            <span>{{ currentTitle[0] }}</span>
          </div>
          <button
            class="mobile-nav-toggle"
            type="button"
            aria-label="刷新当前模块"
            :disabled="!!state.loading"
            @click="loadActiveTab"
          >
            <RefreshCw :size="18" :stroke-width="1.8" :class="{ spinning: !!state.loading }" />
          </button>
        </header>
        <header class="topbar">
          <div>
            <h1>{{ currentTitle[0] }}</h1>
            <p v-if="currentTitle[1]">{{ currentTitle[1] }}</p>
          </div>
          <div class="top-actions">
            <div class="global-search-wrap">
              <label class="search-box">
                <Search :size="17" :stroke-width="1.8" />
                <input
                  ref="globalSearchInput"
                  v-model="filters.global"
                  aria-label="全局搜索后台记录"
                  placeholder="全局搜索：手机号 / 订单号 / 预约"
                  @keydown.enter.prevent="runGlobalSearch"
                  @keydown.esc="closeSearch"
                  @focus="state.searchOpen = !!(state.searchResults.length || state.searchMessage)"
                >
              </label>
              <span class="shortcut-hint">Ctrl/⌘ K</span>
              <button class="search-trigger" type="button" :disabled="state.searching" @click="runGlobalSearch">
                {{ state.searching ? "搜索中" : "搜索" }}
              </button>
              <div v-if="state.searchOpen" class="global-search-panel" role="region" aria-label="全局搜索结果">
                <div class="search-panel-head">
                  <span>全局搜索</span>
                  <strong>{{ state.searching ? "正在查找" : `${numberText(globalSearchTotal)} 条匹配` }}</strong>
                  <button type="button" @click="closeSearch">关闭</button>
                </div>
                <p v-if="state.searchMessage" class="search-message">{{ state.searchMessage }}</p>
                <div v-for="group in state.searchResults" :key="group.key" class="search-group">
                  <div class="search-group-title">
                    <strong>{{ group.label }}</strong>
                    <span>{{ numberText(group.total) }} 条</span>
                  </div>
                  <button
                    v-for="item in group.items"
                    :key="`${group.key}-${item.id}`"
                    class="search-result"
                    type="button"
                    @click="openSearchResult(group, item)"
                  >
                    <span>
                      <strong>{{ item.title }}</strong>
                      <em>{{ item.subtitle || "无补充信息" }}</em>
                    </span>
                    <small>{{ item.status || item.meta || "查看" }}</small>
                  </button>
                </div>
              </div>
            </div>
            <button :class="['secondary-action icon-action', { spinning: !!state.loading }]" aria-label="刷新当前模块" type="button" :disabled="!!state.loading" @click="loadActiveTab(true)">
              <RefreshCw :size="16" :stroke-width="1.8" />
              {{ state.loading ? "同步中" : "刷新" }}
            </button>
            <div class="admin-chip">
              <span class="bell"><Bell :size="18" :stroke-width="1.9" /><em v-if="headerSignalCount">{{ headerSignalCount }}</em></span>
              <span class="avatar"></span>
              <span class="admin-name">{{ currentUser }}</span>
              <span class="role-badge">{{ currentRoleName }}</span>
              <ChevronDown :size="14" :stroke-width="1.8" />
            </div>
          </div>
        </header>

        <section
          v-if="state.activeTab === 'dashboard' && hasPermission('order.read')"
          :class="['order-broadcast-bar', `tone-${orderBroadcastStatusTone}`]"
          aria-label="店内新订单语音播报"
        >
          <div class="broadcast-symbol" aria-hidden="true">
            <Volume2 v-if="orderBroadcast.enabled" :size="22" :stroke-width="1.8" />
            <VolumeX v-else :size="22" :stroke-width="1.8" />
          </div>
          <div class="broadcast-copy" aria-live="polite">
            <div class="broadcast-title-row">
              <strong>店内语音播报</strong>
              <span :class="['broadcast-status', `tone-${orderBroadcastStatusTone}`]">
                <i aria-hidden="true"></i>{{ orderBroadcastStatusLabel }}
              </span>
            </div>
            <p>{{ orderBroadcastStatusDetail }}</p>
            <small>
              最近检查：{{ orderBroadcastLastCheck }}
              <template v-if="orderBroadcast.lastOrderNo"> · 最近播报：{{ orderBroadcast.lastOrderNo }}（{{ formatDate(orderBroadcast.lastAlertAt) }}）</template>
              <template v-if="orderBroadcast.queueCount"> · 待播 {{ orderBroadcast.queueCount }} 条</template>
            </small>
          </div>
          <div class="broadcast-actions">
            <button class="secondary-action icon-action" type="button" @click="testOrderBroadcastSound">
              <Play :size="15" :stroke-width="1.9" />
              测试声音
            </button>
            <button
              :class="['broadcast-toggle', 'icon-action', orderBroadcast.enabled || orderBroadcast.starting ? 'secondary-action' : 'primary-action']"
              type="button"
              :aria-pressed="orderBroadcast.enabled"
              @click="toggleOrderBroadcast"
            >
              <VolumeX v-if="orderBroadcast.enabled || orderBroadcast.starting" :size="16" :stroke-width="1.9" />
              <Volume2 v-else :size="16" :stroke-width="1.9" />
              {{ orderBroadcast.starting ? "取消开启" : (orderBroadcast.enabled ? "停止播报" : "开启播报") }}
            </button>
          </div>
        </section>

        <div v-if="state.moduleError" class="error-banner" role="alert">
          <span>当前模块加载失败</span>
          <strong>{{ state.moduleError }}</strong>
          <button type="button" @click="loadActiveTab">重试</button>
        </div>

        <div v-if="state.runtimeError" class="error-banner runtime-banner" role="alert">
          <span>后台运行异常</span>
          <strong>{{ state.runtimeError }}</strong>
          <button type="button" @click="state.runtimeError = ''">关闭</button>
        </div>

        <div v-if="!state.online" class="network-banner" role="status" aria-live="polite">
          <span>网络连接已断开</span>
          <strong>恢复网络后再继续保存、导出或刷新数据。</strong>
        </div>

        <section v-if="showActiveFilters" class="active-filters" aria-label="当前筛选">
          <span v-for="item in activeFilterLabels" :key="`${item.label}-${item.value}`" class="filter-chip">
            {{ item.label }}：{{ item.value }}
          </span>
          <button v-if="hasClearableFilters" class="clear-filter" type="button" @click="clearActiveFilters">清除筛选</button>
        </section>

        <section v-if="showSavedViewsBar" class="saved-views" aria-label="常用筛选视图">
          <span>常用视图</span>
          <button v-if="hasClearableFilters" class="save-view-button" type="button" @click="saveCurrentView">保存当前筛选</button>
          <div v-if="activeSavedViews.length" class="saved-view-list">
            <button v-for="view in activeSavedViews" :key="view.id" type="button" @click="applySavedView(view)">
              {{ view.name }}
              <i aria-label="删除视图" role="button" tabindex="0" @click.stop="deleteSavedView(view)" @keydown.enter.stop.prevent="deleteSavedView(view)">×</i>
            </button>
          </div>
        </section>

        <section v-if="showWorkflowStrip" class="workflow-strip" aria-label="当前模块状态流">
          <article v-for="step in moduleWorkflowSteps" :key="step.label" :data-tone="step.tone">
            <span>{{ step.label }}</span>
            <strong>{{ step.value }}</strong>
            <small v-if="step.hint">{{ step.hint }}</small>
          </article>
        </section>

        <section v-if="showMetricRow" class="metric-row">
          <article v-for="(card, index) in state.summary" :key="card.label" class="metric-card" :data-tone="card.tone">
            <div class="metric-icon"><component :is="metricIcon(card, index)" :size="24" :stroke-width="1.8" /></div>
            <div>
              <span>{{ card.label }}</span>
              <strong>{{ metricValue(card) }}</strong>
              <p v-if="card.delta">{{ card.delta }}</p>
            </div>
          </article>
        </section>

        <section v-if="state.activeTab === 'dashboard'" class="dashboard-home">
          <div class="dashboard-main">
            <article class="panel-card hero-panel">
              <div class="panel-title">
                <h2>今日茶室</h2>
                <div class="panel-title-meta">
                  <strong class="board-date">{{ state.dashboard?.dateLabel || state.reservationCalendarDate }}</strong>
                  <button class="secondary-action small icon-action" type="button" @click="switchTab('reservations')">
                    <CalendarDays :size="15" :stroke-width="1.8" />
                    预约管理
                  </button>
                </div>
              </div>
              <div class="room-board">
                <div class="room-board-head">
                  <span>茶室</span>
                  <span>10:00</span>
                  <span>12:30</span>
                  <span>15:00</span>
                  <span>17:30</span>
                  <span>20:00</span>
                </div>
                <div v-for="room in (state.dashboard?.roomBoard || [])" :key="room.id || room.room || room.name" class="room-line">
                  <strong>
                    <b>{{ room.name || room.room }}</b>
                    <small>{{ room.capacity || "" }}</small>
                  </strong>
                  <span v-for="slot in room.slots" :key="slot.time" :class="['slot', slot.status === '空闲' || slot.status === '可预约' ? 'free' : slot.status === '进行中' ? 'active' : 'busy']">
                    <b>{{ slot.status || "可预约" }}</b>
                    <small v-if="slot.name">{{ slot.name }}</small>
                    <small v-if="slot.people">{{ slot.people }}人</small>
                  </span>
                </div>
              </div>
              <EmptyState
                v-if="(state.dashboard?.roomBoard || []).length === 0"
                title="暂无茶室配置"
                hint="在「设置管理 → 茶室信息」维护可约茶席后，这里会显示今日时段。"
                action-label="去设置"
                @action="switchTab('settings')"
              />
              <div class="room-legend">
                <span><i class="free"></i>可预约</span>
                <span><i class="busy"></i>已预约</span>
                <span><i class="active"></i>进行中</span>
                <span><i class="done"></i>已结束</span>
              </div>
            </article>

            <aside class="dashboard-side">
              <article class="panel-card action-panel">
                <div class="panel-title"><h2>快捷入口</h2></div>
                <div class="quick-grid">
                  <button v-for="action in visibleQuickActions" :key="action.label" type="button" @click="switchTab(action.tab)">
                    <span><component :is="action.icon" :size="22" :stroke-width="1.7" /></span>
                    {{ action.label }}
                  </button>
                  <div v-if="visibleQuickActions.length === 0" class="empty-state">暂无快捷入口</div>
                </div>
              </article>
              <article class="panel-card insight-card">
                <div class="panel-title"><h2>今日结构</h2></div>
                <div class="insight-stats compact">
                  <span>订单<strong>{{ numberText(dashboardInsight.orderCount) }}</strong></span>
                  <span>客单价<strong>¥{{ numberText(dashboardInsight.averagePrice) }}</strong></span>
                  <span>营业额<strong>¥{{ numberText(dashboardInsight.revenue) }}</strong></span>
                </div>
                <ul class="donut-legend compact">
                  <li v-for="segment in dashboardInsight.segments" :key="segment.label" :class="segment.className">
                    <span></span>{{ segment.label }} <strong>{{ segment.value }}%</strong>
                  </li>
                </ul>
              </article>
            </aside>
          </div>

          <div class="dashboard-feeds">
            <article class="panel-card list-panel">
              <div class="panel-title">
                <h2>最新预约</h2>
                <button class="link-more" type="button" @click="switchTab('reservations')">更多 ›</button>
              </div>
              <div class="flow-list feed-list">
                <button v-for="item in (state.dashboard?.recentReservations || []).slice(0, 6)" :key="item._id" type="button" @click="switchTab('reservations')">
                  <span class="feed-avatar">{{ (maskName(item.name || item.customerName) || "访").slice(0, 1) }}</span>
                  <span class="feed-main">
                    <strong>{{ maskName(item.name || item.customerName) || "访客" }}</strong>
                    <small>{{ item.day || item.date }} · {{ item.roomName || item.room }}</small>
                  </span>
                  <em>{{ item.status || "已预约" }}</em>
                </button>
                <p v-if="!(state.dashboard?.recentReservations || []).length" class="feed-empty">暂无预约</p>
              </div>
            </article>
            <article class="panel-card list-panel">
              <div class="panel-title">
                <h2>最新报名</h2>
                <button class="link-more" type="button" @click="switchTab('signups')">更多 ›</button>
              </div>
              <div class="flow-list feed-list">
                <button v-for="item in (state.dashboard?.recentSignups || []).slice(0, 6)" :key="item._id" type="button" @click="switchTab('signups')">
                  <span class="feed-avatar">{{ (item.eventTitle || item.title || "茶").slice(0, 1) }}</span>
                  <span class="feed-main">
                    <strong>{{ item.eventTitle || item.title || "活动报名" }}</strong>
                    <small>{{ maskName(item.name || item.customerName) || "访客" }} · {{ item.status }}</small>
                  </span>
                  <em>{{ item.people || item.count || 1 }}人</em>
                </button>
                <p v-if="!(state.dashboard?.recentSignups || []).length" class="feed-empty">暂无报名</p>
              </div>
            </article>
            <article class="panel-card list-panel">
              <div class="panel-title">
                <h2>最新订单</h2>
                <button class="link-more" type="button" @click="switchTab('orders')">更多 ›</button>
              </div>
              <div class="flow-list feed-list">
                <button v-for="item in (state.dashboard?.recentOrders || []).slice(0, 6)" :key="item._id" type="button" @click="switchTab('orders')">
                  <span class="feed-avatar">单</span>
                  <span class="feed-main">
                    <strong>{{ item.orderNo || "订单" }}</strong>
                    <small>{{ item.status }} · {{ formatDate(item.createdAt) }}</small>
                  </span>
                  <em>¥{{ money(item.total) }}</em>
                </button>
                <p v-if="!(state.dashboard?.recentOrders || []).length" class="feed-empty">暂无订单</p>
              </div>
            </article>
          </div>
        </section>

        <section v-if="state.activeTab === 'catalog'" class="list-workspace">
          <article class="panel-card data-panel">
            <div class="panel-toolbar catalog-toolbar">
              <div class="segmented">
                <button v-for="item in collectionTabs" :key="item.key" :class="{ active: state.collection === item.key }" type="button" @click="selectCollection(item.key)">
                  {{ item.label }}
                </button>
              </div>
              <div class="catalog-filters">
                <input v-model="filters.catalog" class="line-input" aria-label="筛选商品" placeholder="名称 / ID / 类型">
                <select
                  v-if="isTeaProductsCollection()"
                  v-model="filters.catalogProductType"
                  class="line-input catalog-select"
                  aria-label="商品类型"
                >
                  <option v-for="opt in CATALOG_PRODUCT_TYPE_OPTIONS" :key="opt.value || 'all-types'" :value="opt.value">{{ opt.label }}</option>
                </select>
                <select v-model="filters.catalogShelf" class="line-input catalog-select" aria-label="上架状态">
                  <option value="">全部状态</option>
                  <option v-for="opt in CATALOG_SHELF_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
                <!-- 事件/茶室仍用下拉；茶叶/堂饮改用下方分类条 -->
                <select
                  v-if="!supportsProductShelf()"
                  v-model="filters.catalogCategory"
                  class="line-input catalog-select"
                  aria-label="分类"
                >
                  <option value="">全部分类</option>
                  <option v-for="cat in catalogCategoryOptions" :key="cat" :value="cat">{{ cat }}</option>
                </select>
                <select v-model="filters.catalogFlag" class="line-input catalog-select" aria-label="标记">
                  <option v-for="opt in CATALOG_FLAG_OPTIONS" :key="opt.value || 'all'" :value="opt.value">{{ opt.label }}</option>
                </select>
              </div>
            </div>
            <!-- 方案 A：顶部分类胶囊筛选 + 配置入口 -->
            <div
              v-if="supportsProductShelf() && state.activeTab === 'catalog'"
              class="catalog-category-bar"
              role="tablist"
              :aria-label="isDrinksCollection() ? '按档位筛选' : '按分类筛选'"
            >
              <button
                type="button"
                role="tab"
                :aria-selected="!filters.catalogCategory"
                :class="['catalog-cat-chip', { active: !filters.catalogCategory }]"
                @click="setCatalogCategoryFilter('')"
              >全部</button>
              <button
                v-for="cat in catalogCategoryOptions"
                :key="`chip-${cat}`"
                type="button"
                role="tab"
                :aria-selected="filters.catalogCategory === cat"
                :class="['catalog-cat-chip', { active: filters.catalogCategory === cat }]"
                @click="setCatalogCategoryFilter(cat)"
              >{{ cat }}</button>
              <button
                v-if="hasPermission('catalog.write')"
                type="button"
                class="catalog-cat-config ghost-button small"
                @click="openCategoryManager"
              >{{ isDrinksCollection() ? "配置档位" : "配置分类" }}</button>
            </div>
            <div class="list-header">
              <div>
                <h2>{{ catalogListTitle }}</h2>
                <p v-if="isTeaProductsCollection()" class="product-center-hint">统一目录，按商品类型进入对应配置；分类决定小程序展示位置。</p>
              </div>
              <div class="list-header-actions">
                <template v-if="hasPermission('catalog.write') && state.selectedCatalogIds.length">
                  <span class="batch-count">已选 {{ state.selectedCatalogIds.length }}</span>
                  <button class="ghost-button small" type="button" @click="batchCatalogShelf('off')">批量下架</button>
                  <button class="ghost-button small" type="button" @click="batchCatalogShelf('on')">批量上架</button>
                  <button class="ghost-button small" type="button" @click="clearCatalogSelection">取消选择</button>
                </template>
                <template v-if="hasPermission('catalog.write') && isTeaProductsCollection()">
                  <button class="secondary-action small" type="button" @click="resetCatalog">新建普通商品</button>
                  <button class="secondary-action small" type="button" @click="resetFixedGiftBox">新建固定礼盒</button>
                  <button class="primary-action small" type="button" @click="openGiftBoxEditor(null)">新建自选礼盒</button>
                </template>
                <button
                  v-else-if="hasPermission('catalog.write')"
                  class="primary-action small"
                  type="button"
                  @click="resetCatalog"
                >新建</button>
              </div>
            </div>
            <div class="table-wrap">
              <table>
                <caption>{{ catalogListTitle }}</caption>
                <thead>
                  <tr>
                    <th scope="col" class="col-check">
                      <input
                        type="checkbox"
                        :checked="allFilteredCatalogSelected"
                        :disabled="!batchSelectableCatalogRows.length"
                        aria-label="全选当前可批量操作的商品"
                        @change="toggleSelectAllFilteredCatalog($event.target.checked)"
                        @click.stop
                      >
                    </th>
                    <th scope="col">{{ catalogTableCols.name }}</th>
                    <th v-if="isTeaProductsCollection()" scope="col">商品类型</th>
                    <th scope="col">{{ catalogTableCols.category }}</th>
                    <th scope="col">{{ catalogTableCols.price }}</th>
                    <th v-if="isTeaProductsCollection() || isDrinksCollection()" scope="col">成本</th>
                    <th scope="col">{{ catalogTableCols.meta }}</th>
                    <th scope="col">{{ catalogTableCols.stock }}</th>
                    <th scope="col">状态</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="item in filteredCatalog"
                    :key="catalogRowKey(item)"
                    :class="['interactive-row', { selected: isProductCenterRowSelected(item) }]"
                    role="button"
                    tabindex="0"
                    :aria-selected="isProductCenterRowSelected(item)"
                    :aria-label="`编辑商品：${displayName(item)}`"
                    @click="editProductCenterRow(item)"
                    @keydown.enter.prevent="editProductCenterRow(item)"
                    @keydown.space.prevent="editProductCenterRow(item)"
                  >
                    <td class="col-check" @click.stop>
                      <input
                        v-if="!isGiftBoxCatalogRow(item)"
                        type="checkbox"
                        :checked="state.selectedCatalogIds.includes(item.id)"
                        :aria-label="`选择 ${displayName(item)}`"
                        @change="toggleCatalogRowSelect(item.id, $event.target.checked)"
                      >
                      <span v-else class="catalog-no-batch" title="自选礼盒请单独编辑">—</span>
                    </td>
                    <td><strong>{{ displayName(item) }}</strong><small>{{ item.id }}</small></td>
                    <td v-if="isTeaProductsCollection()"><span :class="['product-type-pill', catalogProductType(item)]">{{ catalogProductTypeLabel(item) }}</span></td>
                    <td>{{ displayCatalogCategory(item) }}</td>
                    <td>{{ displayCatalogPrice(item) }}</td>
                    <td v-if="isTeaProductsCollection() || isDrinksCollection()">{{ displayCatalogCost(item) }}</td>
                    <td>{{ displayCatalogMeta(item) }}</td>
                    <td>{{ displayInventory(item) }}</td>
                    <td>
                      <span :class="['status-pill', productCenterStatusTone(item)]">{{ productCenterStatusLabel(item) }}</span>
                    </td>
                    <td>
                      <div class="row-actions" @click.stop>
                        <button v-if="hasPermission('catalog.write')" class="ghost-button small" type="button" @click="editProductCenterRow(item)">编辑</button>
                        <button
                          v-if="hasPermission('catalog.write') && !isGiftBoxCatalogRow(item)"
                          class="ghost-button small"
                          type="button"
                          @click="toggleCatalog(item)"
                        >{{ isCatalogOffShelf(item) ? "恢复" : "下架" }}</button>
                        <button
                          v-if="hasPermission('catalog.write') && (isGiftBoxCatalogRow(item) || isCatalogOffShelf(item))"
                          class="ghost-button small danger-text"
                          type="button"
                          @click="removeProductCenterRow(item)"
                        >删除</button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <EmptyState v-if="filteredCatalog.length === 0" :title="emptyTitle('catalog')" :hint="emptyHint('catalog')" :action-label="emptyActionLabel('catalog')" @action="handleEmptyAction('catalog')" />
          </article>

          <!-- 右侧滑出编辑：不全屏并排占版面 -->
          <div v-if="state.catalogDrawerOpen" class="editor-drawer" role="dialog" aria-modal="true" :aria-label="isCreatingCatalog ? `新建${catalogEntityLabel}` : `编辑${catalogEntityLabel}`">
            <div class="editor-drawer-mask" @click="closeCatalogDrawer"></div>
            <aside class="panel-card editor-panel drawer-panel">
              <div class="panel-title">
                <h2>{{ isCreatingCatalog ? `新建${catalogEntityLabel}` : `编辑${catalogEntityLabel}` }}</h2>
                <button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeCatalogDrawer">×</button>
              </div>
              <p class="editor-hint">
                {{ isDrinksCollection()
                  ? "标 * 为必填：茶品名称、所属档位、茶叶成本、主图。价格留空跟随档位价。"
                  : isTeaProductsCollection()
                    ? "标 * 为必填：名称、类别、上架状态、销售规格（名/售价/库存）、主图。产地·年份·口感可空。"
                    : "填写前台展示与履约所需信息后保存。" }}
              </p>
              <form class="editor-grid" @submit.prevent="saveCatalog">
                <label v-if="!isCreatingCatalog"><span>编号</span><input :value="forms.catalog.id" readonly></label>
                <input v-if="isCreatingCatalog" type="hidden" v-model="forms.catalog.id">

                <!-- ===== 商城茶叶 ===== -->
                <template v-if="isTeaProductsCollection()">
                  <label>
                    <span>商品类型</span>
                    <input :value="forms.catalog.productType === 'fixed_giftbox' ? '固定礼盒' : '普通商品'" readonly>
                  </label>
                  <label>
                    <span>名称 <em class="req" aria-label="必填">*</em></span>
                    <input v-model="forms.catalog.name" required placeholder="例如：有机红茶">
                  </label>
                  <label>
                    <span>类别 <em class="req" aria-label="必填">*</em></span>
                    <select v-model="catalogCategoryChoice" class="catalog-select-input" required @change="onCatalogCategoryChoiceChange">
                      <option v-for="cat in catalogCategorySelectOptions" :key="cat" :value="cat">{{ cat }}</option>
                      <option :value="SELECT_CUSTOM_VALUE">自定义…</option>
                    </select>
                  </label>
                  <label v-if="catalogCategoryChoice === SELECT_CUSTOM_VALUE">
                    <span>自定义类别 <em class="req" aria-label="必填">*</em></span>
                    <input v-model="forms.catalog.category" required placeholder="输入新类别名，保存时自动登记">
                  </label>
                  <label>
                    <span>上架状态 <em class="req" aria-label="必填">*</em></span>
                    <select v-model="forms.catalog.shelfStatus" class="catalog-select-input" required @change="applyCatalogShelfStatus(forms.catalog.shelfStatus)">
                      <option v-for="opt in CATALOG_SHELF_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                    </select>
                  </label>
                  <label><span>产地</span><input v-model="forms.catalog.origin" placeholder="选填，前台详情展示"></label>
                  <div class="year-picker-field">
                    <span>年份</span>
                    <div class="year-picker" :class="{ open: yearPickerOpen }">
                      <button
                        type="button"
                        class="year-picker-trigger catalog-select-input"
                        :aria-expanded="yearPickerOpen"
                        aria-haspopup="dialog"
                        @click="toggleYearPicker"
                      >
                        {{ forms.catalog.year || "选择年份（可空）" }}
                      </button>
                      <div v-if="yearPickerOpen" class="year-picker-panel" role="dialog" aria-label="选择年份">
                        <div class="year-picker-header">
                          <button type="button" class="year-picker-nav" aria-label="上一个十年" @click="shiftYearPickerDecade(-10)">‹</button>
                          <strong>{{ yearPickerRangeLabel }}</strong>
                          <button type="button" class="year-picker-nav" aria-label="下一个十年" @click="shiftYearPickerDecade(10)">›</button>
                        </div>
                        <div class="year-picker-grid">
                          <button
                            v-for="cell in yearPickerCells"
                            :key="cell.year"
                            type="button"
                            class="year-picker-cell"
                            :class="{
                              muted: !cell.inDecade,
                              active: String(forms.catalog.year) === cell.label,
                              disabled: cell.disabled
                            }"
                            :disabled="cell.disabled"
                            @click="selectTeaYear(cell.year)"
                          >{{ cell.label }}</button>
                        </div>
                        <div class="year-picker-footer">
                          <button type="button" class="ghost-button small" @click="selectTeaYear('')">不填</button>
                          <button type="button" class="ghost-button small" @click="closeYearPicker">关闭</button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div class="wide specs-editor">
                    <div class="specs-editor-head">
                      <strong>销售规格 <em class="req" aria-label="必填">*</em></strong>
                      <button type="button" class="ghost-button small" @click="addCatalogSpec">＋ 添加规格</button>
                    </div>
                    <p class="specs-editor-hint">至少 1 条。规格名 / 售价 / 成本 / 库存为必填；净含量选填。每个规格独立库存，首条为列表展示价。</p>
                    <table class="specs-table">
                      <thead>
                        <tr>
                          <th>规格名 <em class="req">*</em></th>
                          <th>净含量</th>
                          <th>售价 <em class="req">*</em></th>
                          <th>茶叶成本 <em class="req">*</em></th>
                          <th v-if="forms.catalog.productType === 'fixed_giftbox'">礼盒成本 <em class="req">*</em></th>
                          <th>库存 <em class="req">*</em></th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(spec, index) in forms.catalog.specs" :key="`spec-${index}`">
                          <td><input v-model="spec.label" placeholder="一泡 / 50g" required @change="syncCatalogPriceFromSpecs"></td>
                          <td><input v-model="spec.weight" placeholder="5g"></td>
                          <td><input v-model.number="spec.price" type="number" min="0" step="0.01" required @change="syncCatalogPriceFromSpecs"></td>
                          <td><input v-model="spec.teaCostYuan" type="number" min="0" step="0.01" placeholder="必填，如 0" required></td>
                          <td v-if="forms.catalog.productType === 'fixed_giftbox'"><input v-model="spec.boxCostYuan" type="number" min="0" step="0.01" placeholder="必填，如 0" required></td>
                          <td><input v-model.number="spec.stock" type="number" min="0" step="1" required @change="syncCatalogStockFromSpecs"></td>
                          <td>
                            <button v-if="forms.catalog.specs.length > 1" type="button" class="ghost-button small danger-text" @click="removeCatalogSpec(index)">删</button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                    <p class="specs-editor-hint">合计可售库存：{{ forms.catalog.stock || 0 }}</p>
                  </div>

                                    <div class="wide image-dropzone-field">
                    <span>主图 <em class="req" aria-label="必填">*</em></span>
                    <input
                      ref="catalogImageInput"
                      class="image-dropzone-input"
                      accept="image/*"
                      type="file"
                      @change="uploadFormImage('catalog', $event)"
                      @click.stop
                      style="display:none"
                    >
                    <div v-if="catalogImages.length" class="catalog-gallery" aria-label="已上传图片（第一张为主图）">
                      <div v-for="(img, idx) in catalogImages" :key="img" :class="['catalog-gallery-item', { 'is-main': idx === 0 }]">
                        <img :src="catalogImageUrl(img)" :alt="idx === 0 ? '主图' : ('图片 ' + (idx + 1))">
                        <em v-if="idx === 0" class="main-badge">主图</em>
                        <div class="gallery-actions">
                          <button type="button" title="左移/设为主图" :disabled="idx === 0" @click="moveCatalogImage(idx, -1)">◀</button>
                          <button type="button" title="右移" :disabled="idx === catalogImages.length - 1" @click="moveCatalogImage(idx, 1)">▶</button>
                          <button type="button" title="删除" class="gallery-remove" @click="removeCatalogImage(idx)">✕</button>
                        </div>
                      </div>
                      <button type="button" class="catalog-gallery-add" aria-label="添加图片" @click="triggerCatalogImagePick">
                        <Upload :size="22" :stroke-width="1.6" />
                        <span>添加</span>
                      </button>
                    </div>
                    <div
                      v-else
                      class="image-dropzone"
                      :class="{ dragging: catalogImageDragOver }"
                      role="button"
                      tabindex="0"
                      :aria-label="'上传' + '主图'"
                      @click="triggerCatalogImagePick"
                      @keydown.enter.prevent="triggerCatalogImagePick"
                      @dragover.prevent="catalogImageDragOver = true"
                      @dragleave.prevent="catalogImageDragOver = false"
                      @drop.prevent="onCatalogImageDrop"
                    >
                      <div class="image-dropzone-empty">
                        <Upload :size="28" :stroke-width="1.6" />
                        <strong>点击上传主图</strong>
                        <span>{{ uploadState.catalog || "第一张为主图，可多张 · JPG / PNG · 建议 1:1" }}</span>
                      </div>
                    </div>
                  </div>
                  <label class="wide"><span>口感</span><textarea v-model="forms.catalog.taste" rows="3" placeholder="选填，商城列表与详情展示"></textarea></label>
                </template>

                <!-- ===== 堂饮：档位下的茶品 ===== -->
                <template v-else-if="isDrinksCollection()">
                  <label><span>茶品名称</span><input v-model="forms.catalog.name" required placeholder="古树红茶 / 花香大红袍…"></label>
                  <label>
                    <span>所属档位</span>
                    <select v-model="catalogCategoryChoice" class="catalog-select-input" required @change="onCatalogCategoryChoiceChange">
                      <option v-for="cat in catalogCategorySelectOptions" :key="cat" :value="cat">{{ cat }}</option>
                    </select>
                  </label>
                  <label>
                    <span>价格</span>
                    <input v-model.number="forms.catalog.price" type="number" min="0" step="0.01" placeholder="留空跟随档位价">
                  </label>
                  <label>
                    <span>茶叶成本（元，财务报表用） <em class="req" aria-label="必填">*</em></span>
                    <input v-model="forms.catalog.teaCostYuan" type="number" min="0" step="0.01" placeholder="必填，无则填 0" required>
                  </label>
                  <p class="wide specs-editor-hint">
                    价格留空时自动用档位价（¥{{ drinkTierPrice }}）；填了则本茶款单独计价。
                  </p>
                  <label>
                    <span>上架状态</span>
                    <select v-model="forms.catalog.shelfStatus" class="catalog-select-input" @change="applyCatalogShelfStatus(forms.catalog.shelfStatus)">
                      <option v-for="opt in CATALOG_SHELF_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                    </select>
                  </label>
                  <label>
                    <span>分组</span>
                    <input v-model="forms.catalog.groupName" placeholder="如红茶、普洱、单丛…">
                  </label>
                  <label class="wide"><span>副标题</span><input v-model="forms.catalog.subtitle" placeholder="点单卡片副文案，可空"></label>

                                    <div class="wide image-dropzone-field">
                    <span>茶品图 <em class="req" aria-label="必填">*</em></span>
                    <input
                      ref="catalogImageInput"
                      class="image-dropzone-input"
                      accept="image/*"
                      type="file"
                      @change="uploadFormImage('catalog', $event)"
                      @click.stop
                      style="display:none"
                    >
                    <div v-if="catalogImages.length" class="catalog-gallery" aria-label="已上传图片（第一张为主图）">
                      <div v-for="(img, idx) in catalogImages" :key="img" :class="['catalog-gallery-item', { 'is-main': idx === 0 }]">
                        <img :src="catalogImageUrl(img)" :alt="idx === 0 ? '主图' : ('图片 ' + (idx + 1))">
                        <em v-if="idx === 0" class="main-badge">主图</em>
                        <div class="gallery-actions">
                          <button type="button" title="左移/设为主图" :disabled="idx === 0" @click="moveCatalogImage(idx, -1)">◀</button>
                          <button type="button" title="右移" :disabled="idx === catalogImages.length - 1" @click="moveCatalogImage(idx, 1)">▶</button>
                          <button type="button" title="删除" class="gallery-remove" @click="removeCatalogImage(idx)">✕</button>
                        </div>
                      </div>
                      <button type="button" class="catalog-gallery-add" aria-label="添加图片" @click="triggerCatalogImagePick">
                        <Upload :size="22" :stroke-width="1.6" />
                        <span>添加</span>
                      </button>
                    </div>
                    <div
                      v-else
                      class="image-dropzone"
                      :class="{ dragging: catalogImageDragOver }"
                      role="button"
                      tabindex="0"
                      :aria-label="'上传' + '茶品图'"
                      @click="triggerCatalogImagePick"
                      @keydown.enter.prevent="triggerCatalogImagePick"
                      @dragover.prevent="catalogImageDragOver = true"
                      @dragleave.prevent="catalogImageDragOver = false"
                      @drop.prevent="onCatalogImageDrop"
                    >
                      <div class="image-dropzone-empty">
                        <Upload :size="28" :stroke-width="1.6" />
                        <strong>点击上传茶品图</strong>
                        <span>{{ uploadState.catalog || "第一张为主图，可多张 · 点单卡片用第一张" }}</span>
                      </div>
                    </div>
                  </div>
                </template>

                <!-- ===== 茶室 / 活动：维持履约字段（非商品最小集） ===== -->
                <template v-else>
                  <label><span>名称</span><input v-model="forms.catalog.name" :placeholder="state.collection === 'events' ? '可留空，使用标题' : '茶室名称'"></label>
                  <label v-if="state.collection === 'events'"><span>标题</span><input v-model="forms.catalog.title" required placeholder="活动标题"></label>
                  <template v-if="state.collection === 'events'">
                    <label>
                      <span>分类</span>
                      <select v-model="catalogCategoryChoice" class="catalog-select-input" required @change="onCatalogCategoryChoiceChange">
                        <option v-for="cat in catalogCategorySelectOptions" :key="cat" :value="cat">{{ cat }}</option>
                        <option :value="SELECT_CUSTOM_VALUE">自定义…</option>
                      </select>
                    </label>
                    <label v-if="catalogCategoryChoice === SELECT_CUSTOM_VALUE">
                      <span>自定义分类</span>
                      <input v-model="forms.catalog.category" required placeholder="与小程序活动 Tab 对齐更佳">
                    </label>
                  </template>
                  <label>
                    <span>状态 <em v-if="state.collection === 'events'" class="req">*</em></span>
                    <select v-model="forms.catalog.status" class="catalog-select-input" required>
                      <option v-for="opt in catalogStatusSelectOptions" :key="opt" :value="opt">{{ opt }}</option>
                    </select>
                  </label>
                  <p v-if="state.collection === 'events'" class="wide specs-editor-hint">
                    前台状态由此控制：敬请期待（默认不可报）→ 报名中（可报）→ 已满/已结束/已取消。人数满时前台自动显示已满。
                  </p>
                  <label v-if="state.collection === 'events'"><span>价格</span><input v-model.number="forms.catalog.price" type="number" min="0" step="0.01"></label>
                  <label v-if="state.collection === 'events'"><span>名额</span><input v-model.number="forms.catalog.quota" type="number" min="1"></label>
                  <label v-if="state.collection === 'events'"><span>已报名</span><input v-model.number="forms.catalog.signed" type="number" min="0"></label>
                  <label v-if="state.collection === 'events'">
                    <span>日期</span>
                    <input v-model="catalogDateIso" type="date" @change="onCatalogDateIsoChange">
                  </label>
                  <label v-if="state.collection === 'events' && forms.catalog.date" class="field-hint-label">
                    <span>前台展示</span>
                    <input :value="forms.catalog.date" readonly>
                  </label>
                  <label v-if="state.collection === 'events'">
                    <span>时间</span>
                    <input v-model="forms.catalog.time" type="time" step="60">
                  </label>
                  <label v-if="state.collection === 'events'"><span>地点</span><input v-model="forms.catalog.place" placeholder="活动地点"></label>
                                    <div class="wide image-dropzone-field">
                    <span>图片 <em class="req" aria-label="必填">*</em></span>
                    <input
                      ref="catalogImageInput"
                      class="image-dropzone-input"
                      accept="image/*"
                      type="file"
                      @change="uploadFormImage('catalog', $event)"
                      @click.stop
                      style="display:none"
                    >
                    <div v-if="catalogImages.length" class="catalog-gallery" aria-label="已上传图片（第一张为主图）">
                      <div v-for="(img, idx) in catalogImages" :key="img" :class="['catalog-gallery-item', { 'is-main': idx === 0 }]">
                        <img :src="catalogImageUrl(img)" :alt="idx === 0 ? '主图' : ('图片 ' + (idx + 1))">
                        <em v-if="idx === 0" class="main-badge">主图</em>
                        <div class="gallery-actions">
                          <button type="button" title="左移/设为主图" :disabled="idx === 0" @click="moveCatalogImage(idx, -1)">◀</button>
                          <button type="button" title="右移" :disabled="idx === catalogImages.length - 1" @click="moveCatalogImage(idx, 1)">▶</button>
                          <button type="button" title="删除" class="gallery-remove" @click="removeCatalogImage(idx)">✕</button>
                        </div>
                      </div>
                      <button type="button" class="catalog-gallery-add" aria-label="添加图片" @click="triggerCatalogImagePick">
                        <Upload :size="22" :stroke-width="1.6" />
                        <span>添加</span>
                      </button>
                    </div>
                    <div
                      v-else
                      class="image-dropzone"
                      :class="{ dragging: catalogImageDragOver }"
                      role="button"
                      tabindex="0"
                      :aria-label="'上传' + '图片'"
                      @click="triggerCatalogImagePick"
                      @keydown.enter.prevent="triggerCatalogImagePick"
                      @dragover.prevent="catalogImageDragOver = true"
                      @dragleave.prevent="catalogImageDragOver = false"
                      @drop.prevent="onCatalogImageDrop"
                    >
                      <div class="image-dropzone-empty">
                        <Upload :size="28" :stroke-width="1.6" />
                        <strong>点击上传图片</strong>
                        <span>{{ uploadState.catalog || "第一张为主图，可多张 · JPG / PNG" }}</span>
                      </div>
                    </div>
                  </div>
                  <label v-if="state.collection === 'events'" class="wide"><span>简介</span><textarea v-model="forms.catalog.summary" rows="3"></textarea></label>
                </template>

                <div class="drawer-actions wide">
                  <button type="button" class="secondary-action" @click="closeCatalogDrawer">取消</button>
                  <button
                    v-if="hasPermission('catalog.write') && !isCreatingCatalog && isCatalogOffShelf(forms.catalog)"
                    class="danger-action"
                    type="button"
                    @click="removeCatalog(forms.catalog)"
                  >删除</button>
                  <button v-if="hasPermission('catalog.write')" class="primary-action" type="submit">{{ isCreatingCatalog ? "创建并上架" : "保存" }}</button>
                  <div v-else class="permission-note">当前角色仅可查看。</div>
                </div>
              </form>
            </aside>
          </div>

          <!-- 方案 A：配置分类/档位 — 居中宽弹窗（非窄侧栏） -->
          <div
            v-if="state.categoryManagerOpen"
            class="category-modal-backdrop"
            role="dialog"
            aria-modal="true"
            :aria-label="isDrinksCollection() ? '配置堂饮档位' : '配置茶叶分类'"
            @click.self="closeCategoryManager"
            @keydown.esc.prevent="closeCategoryManager"
          >
            <div class="category-modal panel-card">
              <div class="panel-title">
                <h2>{{ isDrinksCollection() ? "配置档位" : "配置分类" }}</h2>
                <button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeCategoryManager">×</button>
              </div>
              <p class="editor-hint">
                {{ isDrinksCollection()
                  ? "档位＝点单左侧（初见/知味…），含价格与主图；茶品在列表「新建」并挂到档位下。"
                  : "分类决定商城侧栏与列表筛选。排序越小越靠前。可在上方胶囊条快速筛选商品。" }}
              </p>
              <form class="editor-grid category-manager-form" @submit.prevent="saveManagedCategory">
                <label>
                  <span>{{ isDrinksCollection() ? "档位名称" : "类别名称" }} <em class="req">*</em></span>
                  <input v-model="categoryForm.name" required maxlength="20" :placeholder="isDrinksCollection() ? '如：初见' : '如：红茶'">
                </label>
                <label>
                  <span>排序</span>
                  <input v-model.number="categoryForm.sort" type="number" min="0" step="1">
                </label>
                <template v-if="isDrinksCollection()">
                  <label>
                    <span>价格 <em class="req">*</em></span>
                    <input v-model.number="categoryForm.price" type="number" min="0" step="0.01" required>
                  </label>
                  <label>
                    <span>单位 <em class="req">*</em></span>
                    <input v-model="categoryForm.unit" required placeholder="道 / 壶">
                  </label>
                  <label class="wide">
                    <span>标语</span>
                    <input v-model="categoryForm.tagline" placeholder="点单页大图下一句话">
                  </label>
                  <label>
                    <span>冲泡</span>
                    <input v-model="categoryForm.brewStyle" placeholder="热泡茶">
                  </label>
                  <label class="file-picker wide">
                    <span>档位主图</span>
                    <Upload :size="17" :stroke-width="1.8" />
                    <input accept="image/*" type="file" @change="uploadFormImage('category', $event)">
                    <em>{{ uploadState.category || "点击上传到云存储" }}</em>
                  </label>
                  <div class="wide catalog-image-preview">
                    <img v-if="displayImage(categoryForm.image)" :src="displayImage(categoryForm.image)" alt="档位主图预览">
                    <div v-else-if="categoryForm.image && String(categoryForm.image).startsWith('cloud://')" class="catalog-image-placeholder">已绑定云存储图片</div>
                    <div v-else class="catalog-image-placeholder">上传后点单页大图即用此图</div>
                  </div>
                </template>
                <label class="wide category-manager-actions">
                  <span></span>
                  <div class="row-actions">
                    <button v-if="categoryForm.id" type="button" class="ghost-button small" @click="resetCategoryForm">清空表单</button>
                    <button class="primary-action small" type="submit">{{ categoryForm.id ? "保存" : (isDrinksCollection() ? "添加档位" : "添加分类") }}</button>
                  </div>
                </label>
              </form>
              <div class="table-wrap category-manager-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{{ isDrinksCollection() ? "档位" : "分类" }}</th>
                      <th v-if="isDrinksCollection()" scope="col">价格</th>
                      <th scope="col">排序</th>
                      <th scope="col">商品数</th>
                      <th scope="col">状态</th>
                      <th scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="item in managedCategoriesWithCount" :key="item.id">
                      <td><strong>{{ item.name }}</strong><small>{{ item.id }}</small></td>
                      <td v-if="isDrinksCollection()">¥{{ money(item.price) }} / {{ item.unit || item.badge || "道" }}</td>
                      <td>{{ item.sort ?? "-" }}</td>
                      <td>{{ item.productCount }}</td>
                      <td>
                        <span :class="['status-pill', item.visible === false ? 'neutral' : 'good']">
                          {{ item.visible === false ? "已停用" : "启用" }}
                        </span>
                      </td>
                      <td>
                        <div class="row-actions">
                          <button class="ghost-button small" type="button" @click="editManagedCategory(item)">编辑</button>
                          <button class="ghost-button small" type="button" @click="setCatalogCategoryFilter(item.name); closeCategoryManager()">看商品</button>
                          <button class="ghost-button small" type="button" @click="toggleManagedCategory(item)">
                            {{ item.visible === false ? "启用" : "停用" }}
                          </button>
                          <button class="ghost-button small danger-text" type="button" @click="removeManagedCategory(item)">删除</button>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <EmptyState
                  v-if="!managedCategoriesWithCount.length"
                  :title="isDrinksCollection() ? '还没有档位' : '还没有分类'"
                  :hint="isDrinksCollection() ? '先添加初见/知味等档位，再在列表新建茶品。' : '先添加分类，再建商品时下拉选择。'"
                />
              </div>
              <div class="drawer-actions wide">
                <button type="button" class="secondary-action" @click="closeCategoryManager">完成</button>
              </div>
            </div>
          </div>
        </section>

        <template v-if="state.activeTab === 'catalog'">
          <!-- 自选礼盒作为商品类型，在统一商品列表中进入此配置抽屉 -->
          <div v-if="state.giftBoxEditorOpen" class="editor-drawer" role="dialog" aria-modal="true" aria-label="礼盒编辑">
            <div class="editor-drawer-mask" @click="closeGiftBoxEditor"></div>
            <aside class="panel-card detail-panel drawer-panel">
              <div class="panel-title">
                <h2>{{ giftBoxForm.id ? '编辑自选礼盒' : '新建自选礼盒' }}</h2>
                <button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeGiftBoxEditor">×</button>
              </div>
              <div class="settings-fields">
                <label class="wide"><span>礼盒名称 <em class="req">*</em></span><input v-model="giftBoxForm.name" placeholder="如：秋拾双茗礼盒"></label>
                <label class="wide"><span>分类</span><input v-model="giftBoxForm.category" placeholder="礼盒"></label>
                <label class="wide"><span>主图地址（可选）</span><input v-model="giftBoxForm.image" placeholder="https:// 或 cloud:// 图片地址"></label>
                <label class="wide"><span>描述（可选）</span><textarea v-model="giftBoxForm.description" rows="2" placeholder="礼盒卖点文案"></textarea></label>
                <label class="wide"><span>计价模式</span>
                  <select v-model="giftBoxForm.priceMode">
                    <option value="per_brew">按泡计价（每款价 × 泡数 + 包装费）</option>
                    <option value="whole_box">整盒价（每款一个礼盒价）</option>
                  </select>
                </label>
                <label v-if="giftBoxForm.priceMode === 'per_brew'" class="wide"><span>包装费（元）</span><input v-model="giftBoxForm.boxFeeYuan" type="number" min="0" step="0.01"></label>
                <label class="wide"><span>礼盒包材成本（元，财务报表用） <em class="req">*</em></span><input v-model="giftBoxForm.boxCostYuan" type="number" min="0" step="0.01" placeholder="必填，无则填 0" required></label>
                <label class="wide"><span>选择模式</span>
                  <select v-model="giftBoxForm.selectionMode">
                    <option value="single">单选（选 1 款）</option>
                    <option value="double">双拼（选 2 款）</option>
                  </select>
                </label>
                <label class="wide"><span>最少选择款数</span><input v-model.number="giftBoxForm.minTypes" type="number" min="1" max="9"></label>
                <label class="wide"><span>最多选择款数</span><input v-model.number="giftBoxForm.maxTypes" type="number" min="1" max="9"></label>
                <label class="wide"><span>每款泡数</span><input v-model.number="giftBoxForm.brewsPerType" type="number" min="1" max="99"></label>
                <label class="wide giftbox-switch"><span>允许重复选择同款</span><input type="checkbox" v-model="giftBoxForm.allowDuplicate"></label>
                <label class="wide"><span>提示文案（可选，如：三拼请咨询客服下单）</span><input v-model="giftBoxForm.note"></label>
                <label class="wide"><span>礼盒库存</span><input v-model.number="giftBoxForm.stock" type="number" min="0"></label>
                <label class="wide giftbox-switch"><span>上架</span><input type="checkbox" v-model="giftBoxForm.visible"></label>
                <label class="wide"><span>排序（小的在前）</span><input v-model.number="giftBoxForm.sort" type="number" min="0"></label>
              </div>
              <div class="settings-section giftbox-pool-editor">
                <div class="settings-row-actions">
                  <h3>可选茶池（礼盒组件）</h3>
                  <button class="secondary-action small" type="button" @click="addGiftPoolRow">+ 添加茶品</button>
                </div>
                <p class="settings-note">这些茶品是礼盒组成选项，不会在商品列表中重复上架。每项只需填写茶名和{{ giftBoxForm.priceMode === 'whole_box' ? '整盒价' : '每泡价' }}；库存统一按礼盒管理，价格由服务端重算。</p>
                <div v-for="(row, index) in giftBoxForm.pool" :key="index" class="giftbox-pool-row">
                  <input v-model="row.name" placeholder="茶名（如：红茶）">
                  <input v-model="row.priceYuan" type="number" min="0" step="0.01" :placeholder="giftBoxForm.priceMode === 'whole_box' ? '整盒价(元)' : '每泡价(元)'">
                  <input v-model="row.teaCostYuan" type="number" min="0" step="0.01" :placeholder="giftBoxForm.priceMode === 'whole_box' ? '茶成本*(元)' : '每泡成本*(元)'" required>
                  <button class="ghost-button small danger-text" type="button" @click="removeGiftPoolRow(index)">×</button>
                </div>
              </div>
              <div class="action-row">
                <button class="secondary-action" type="button" @click="closeGiftBoxEditor">取消</button>
                <button class="primary-action" type="button" @click="saveGiftBoxPlanForm">保存礼盒</button>
              </div>
            </aside>
          </div>
        </template>

        <section v-if="state.activeTab === 'orders'" class="list-workspace">
          <article class="panel-card data-panel">
            <div class="panel-toolbar order-biz-toolbar">
              <div class="order-biz-tabs" role="tablist" aria-label="订单视图">
                <button
                  v-for="opt in ORDER_QUEUE_OPTIONS"
                  :key="`queue-${opt.value}`"
                  type="button"
                  role="tab"
                  :aria-selected="filters.orderQueue === opt.value"
                  :class="['order-biz-tab', { active: filters.orderQueue === opt.value }]"
                  @click="setOrderQueue(opt.value)"
                >{{ opt.label }}</button>
              </div>
              <div class="order-biz-tabs" role="tablist" aria-label="订单业务线">
                <button
                  v-for="opt in ORDER_BIZ_OPTIONS"
                  :key="opt.value || 'all'"
                  type="button"
                  role="tab"
                  :aria-selected="filters.orderBizType === opt.value"
                  :class="['order-biz-tab', { active: filters.orderBizType === opt.value }]"
                  @click="setOrderBizType(opt.value)"
                >{{ opt.label }}</button>
              </div>
              <select
                v-if="filters.orderQueue === 'all'"
                v-model="filters.orderStatus"
                class="line-input"
                aria-label="筛选订单状态"
                @change="resetPageAndLoad('orders', loadOrders)"
              >
                <option value="">全部状态</option>
                <option>待支付</option><option>已付款</option><option>制作中</option><option>待确认</option><option>待发货</option><option>待自提</option><option>已发货</option><option>已完成</option><option>已取消</option>
              </select>
              <input v-model="filters.orderKeyword" class="line-input" aria-label="搜索订单" placeholder="订单号 / 微信单号 / 姓名 / 手机 / 桌号" @keydown.enter="resetPageAndLoad('orders', loadOrders)">
              <button class="secondary-action small" type="button" @click="resetPageAndLoad('orders', loadOrders)">搜索</button>
              <button v-if="hasPermission('export.read')" class="secondary-action small" type="button" @click="exportOrders">{{ exportScopeLabel }}</button>
            </div>
            <p class="order-queue-hint">{{ orderQueueHint() }}</p>

            <div class="record-list">
              <button v-for="order in state.orders" :key="order._id" :class="['record-row', { selected: state.drawers.order && state.selectedOrderId === order._id }]" type="button" @click="selectOrder(order)">
                <strong>
                  <span class="order-row-title">
                    <i :class="['biz-badge', orderBizTypeOf(order) === 'dinein' ? 'biz-dinein' : 'biz-retail']">{{ orderBizLabel(order) }}</i>
                    <span>{{ order.orderNo || order._id }}</span>
                  </span>
                  <em>¥{{ money(order.total) }}</em>
                </strong>
                <span class="record-meta">
                  <span>{{ orderPayModeLabel(order) }} · {{ orderFulfillmentLabel(order) }}{{ order.tableNo ? ` · 桌${order.tableNo}` : '' }} · {{ orderContactLabel(order) }} · {{ formatDate(order.createdAt) }}</span>
                  <i :class="['record-status', statusTone(order.status)]">{{ order.status }}</i>
                </span>
              </button>
              <EmptyState v-if="state.orders.length === 0" :title="emptyTitle('orders')" :hint="emptyHint('orders')" :action-label="emptyActionLabel('orders')" @action="handleEmptyAction('orders')" />
            </div>
            <div v-if="pageMetaFor('orders').total > pageMetaFor('orders').pageSize" class="pager">
              <span>{{ pageRangeText('orders') }}</span>
              <button type="button" :disabled="pageMetaFor('orders').page <= 1" @click="changePage('orders', -1, loadOrders)">上一页</button>
              <button type="button" :disabled="pageMetaFor('orders').page >= pageMetaFor('orders').pageCount" @click="changePage('orders', 1, loadOrders)">下一页</button>
            </div>
          </article>
          <div v-if="state.drawers.order && selectedOrder" class="editor-drawer" role="dialog" aria-modal="true" aria-label="订单详情">
            <div class="editor-drawer-mask" @click="closeDrawer('order')"></div>
            <aside class="panel-card detail-panel drawer-panel">
            <div class="panel-title"><h2>订单详情</h2><span :class="['status-pill', statusTone(selectedOrder.status)]">{{ selectedOrder.status }}</span><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('order')">×</button></div>
            <DetailRow label="订单号" :value="selectedOrder.orderNo || selectedOrder._id" />
            <DetailRow label="业务线" :value="orderBizLabel(selectedOrder)" />
            <DetailRow label="实付金额" :value="`¥${money(selectedOrder.total)}`" />
            <DetailRow
              v-if="selectedOrder.subtotal || selectedOrder.memberDiscount || selectedOrder.couponDiscount"
              label="价格拆解"
              :value="`原价 ¥${money(selectedOrder.subtotal ?? selectedOrder.total)}${selectedOrder.memberDiscount ? ` · 会员减 ¥${money(selectedOrder.memberDiscount)}` : ''}${selectedOrder.couponDiscount ? ` · 券减 ¥${money(selectedOrder.couponDiscount)}` : ''}`"
            />
            <DetailRow label="支付方式" :value="`${orderPayModeLabel(selectedOrder)} · ${orderPayStatusLabel(selectedOrder)}`" />
            <DetailRow v-if="selectedOrder.transactionId" label="微信支付单号" :value="selectedOrder.transactionId" />
            <DetailRow v-if="selectedOrder.paidAt" label="支付时间" :value="formatDate(selectedOrder.paidAt)" />
            <DetailRow v-if="selectedOrder.refundAmount" label="已退金额" :value="`¥${money(selectedOrder.refundAmount)}${selectedOrder.refundedAt ? `（${formatDate(selectedOrder.refundedAt)}）` : ''}`" />
            <DetailRow label="履约" :value="orderFulfillmentLabel(selectedOrder)" />
            <DetailRow label="桌号" :value="selectedOrder.tableNo || '—'" />
            <DetailRow label="运费" :value="selectedOrder.deliveryMethod === 'shipping' ? ((selectedOrder.freightCollect || selectedOrder.shippingPayMode === 'collect') ? '快递到付（签收付快递员）' : (`在线 ¥${money(selectedOrder.shippingFee)}`)) : '—'" />
            <DetailRow label="客户" :value="selectedOrder.consignee || selectedOrder.memberName || selectedOrder.name || selectedOrder.contactName || '-'" />
            <DetailRow label="电话" :value="selectedOrder.phone || selectedOrder.memberPhone || selectedOrder.mobile || '-'" />
            <DetailRow v-if="selectedOrder.memberCardNo" label="会员卡号" :value="selectedOrder.memberCardNo" />
            <DetailRow label="地址/备注" :value="selectedOrder.address || selectedOrder.pickupNote || selectedOrder.remark || '-'" />
            <DetailRow label="创建时间" :value="formatDate(selectedOrder.createdAt)" />
            <div class="line-items" v-if="selectedOrder.items?.length">
              <div v-for="item in selectedOrder.items" :key="item.id || item.name" class="line-item">
                <span>
                  {{ item.name || item.id || "商品" }}
                  <em v-if="orderItemGiftDetail(item)" class="line-item-detail">{{ orderItemGiftDetail(item) }}</em>
                </span>
                <strong>x{{ item.quantity || 1 }}</strong>
              </div>
            </div>
            <div class="record-timeline" v-if="orderTimeline(selectedOrder).length">
              <h3>处理时间线</h3>
              <div v-for="step in orderTimeline(selectedOrder)" :key="`${step.title}-${formatDate(step.time)}`" :class="['timeline-step', step.tone]">
                <span></span>
                <strong>{{ step.title }}</strong>
                <small>{{ formatDate(step.time) }}</small>
                <p>{{ step.detail || "-" }}</p>
              </div>
            </div>
            <DetailRow label="微信发货" :value="wxShippingStatusText(selectedOrder)" />
            <div class="ship-box" v-if="selectedOrder.status === '待发货'">
              <label>
                <span>快递公司</span>
                <select v-model="orderForm.trackingCompany" aria-label="快递公司">
                  <option v-for="item in EXPRESS_COMPANY_OPTIONS" :key="item.code" :value="item.code">{{ item.label }}（{{ item.code }}）</option>
                </select>
              </label>
              <label><span>快递单号</span><input v-model="orderForm.trackingNo" placeholder="填写后标记发货，将同步微信"></label>
            </div>
            <label v-if="selectedOrder.status === '待支付' || selectedOrder.status === '待确认'" class="cancel-box">
              <span>取消原因</span>
              <input v-model="orderForm.cancelReason" placeholder="必填，审计日志会记录">
            </label>
            <div class="action-row">
              <button v-if="selectedOrder.status === '待确认' && hasPermission('order.write')" class="primary-action" type="button" @click="orderAction('confirm', selectedOrder)">确认接单</button>
              <button v-if="(selectedOrder.status === '已付款' || selectedOrder.status === '制作中') && hasPermission('order.write')" class="secondary-action" type="button" @click="orderAction('prepareDone', selectedOrder)">标记完成（可选）</button>
              <button v-if="selectedOrder.status === '待发货' && hasPermission('order.write')" class="secondary-action" type="button" @click="orderAction('ship', selectedOrder)">标记发货</button>
              <button v-if="selectedOrder.status === '待自提' && hasPermission('order.write')" class="secondary-action" type="button" @click="orderAction('pickup', selectedOrder)">完成自提</button>
              <button
                v-if="hasPermission('order.write') && selectedOrder.transactionId && !selectedOrder.wxShippingUploaded"
                class="secondary-action"
                type="button"
                @click="orderAction('retryWxShipping', selectedOrder)"
              >重试微信发货同步</button>
              <button v-if="(selectedOrder.status === '待支付' || selectedOrder.status === '待确认') && hasPermission('order.write')" class="danger-action" type="button" @click="orderAction('cancel', selectedOrder)">取消订单</button>
              <button v-if="hasPermission('afterSale.write')" class="secondary-action" type="button" @click="startAfterSale(selectedOrder)">转售后处理</button>
              <div v-if="!hasPermission('order.write') && !hasPermission('afterSale.write')" class="permission-note">当前角色仅可查看订单。</div>
            </div>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'afterSales'" class="list-workspace">
          <article class="panel-card data-panel">
            <div class="panel-toolbar">
              <select v-model="filters.afterSaleStatus" class="line-input" aria-label="筛选售后状态" @change="resetPageAndLoad('afterSales', loadAfterSales)">
                <option value="">全部售后</option>
                <option>申请售后</option><option>审核中</option><option>已退款</option><option>已拒绝</option><option>已关闭</option>
              </select>
              <input v-model="filters.afterSaleKeyword" class="line-input" aria-label="搜索售后记录" placeholder="订单号、姓名、手机号、原因" @keydown.enter="resetPageAndLoad('afterSales', loadAfterSales)">
              <button v-if="hasPermission('export.read')" class="secondary-action small" type="button" @click="exportAfterSales">{{ exportScopeLabel }}</button>
            </div>
            <div class="record-list">
              <button
                v-for="order in state.afterSales"
                :key="order._id"
                :class="['record-row', { selected: state.drawers.afterSale && state.selectedAfterSaleId === order._id }]"
                type="button"
                @click="selectAfterSale(order)"
              >
                <strong><span>{{ order.orderNo || order._id }}</span><em>¥{{ money(order.total) }}</em></strong>
                <span class="record-meta">
                  <span>{{ maskName(order.name || order.contactName || order.consignee) || "访客" }} · {{ formatDate(order.afterSaleUpdatedAt || order.updatedAt) }}</span>
                  <i :class="['record-status', statusTone(order.afterSaleStatus || order.status)]">{{ order.afterSaleStatus || order.status }}</i>
                </span>
              </button>
              <EmptyState v-if="state.afterSales.length === 0" :title="emptyTitle('afterSales')" :hint="emptyHint('afterSales')" :action-label="emptyActionLabel('afterSales')" @action="handleEmptyAction('afterSales')" />
            </div>
            <div v-if="pageMetaFor('afterSales').total > pageMetaFor('afterSales').pageSize" class="pager">
              <span>{{ pageRangeText('afterSales') }}</span>
              <button type="button" :disabled="pageMetaFor('afterSales').page <= 1" @click="changePage('afterSales', -1, loadAfterSales)">上一页</button>
              <button type="button" :disabled="pageMetaFor('afterSales').page >= pageMetaFor('afterSales').pageCount" @click="changePage('afterSales', 1, loadAfterSales)">下一页</button>
            </div>
          </article>
          <div v-if="state.drawers.afterSale && selectedAfterSale" class="editor-drawer" role="dialog" aria-modal="true" aria-label="售后处理">
            <div class="editor-drawer-mask" @click="closeDrawer('afterSale')"></div>
            <aside class="panel-card editor-panel drawer-panel">
            <div class="panel-title"><h2>售后处理</h2><span :class="['status-pill', statusTone(selectedAfterSale.afterSaleStatus || '未处理')]">{{ selectedAfterSale.afterSaleStatus || "未处理" }}</span><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('afterSale')">×</button></div>
            <DetailRow label="订单号" :value="selectedAfterSale.orderNo || selectedAfterSale._id" />
            <DetailRow label="金额" :value="`¥${money(selectedAfterSale.total)}`" />
            <DetailRow label="支付方式 / 状态" :value="`${selectedAfterSale.payMode === 'balance' ? '会员余额' : (selectedAfterSale.payMode === 'wechat' ? '微信支付' : (selectedAfterSale.payMode || '-'))} · ${selectedAfterSale.payStatus === 'refunded' ? '已全额退款' : (selectedAfterSale.payStatus === 'partial_refunded' ? '已部分退款' : (selectedAfterSale.payStatus === 'paid' ? '已支付' : (selectedAfterSale.payStatus || '-')))}`" />
            <DetailRow label="客户" :value="maskName(selectedAfterSale.name || selectedAfterSale.contactName || selectedAfterSale.consignee) || '-'" />
            <div class="record-timeline" v-if="orderTimeline(selectedAfterSale).length">
              <h3>售后时间线</h3>
              <div v-for="step in orderTimeline(selectedAfterSale)" :key="`${step.title}-${formatDate(step.time)}`" :class="['timeline-step', step.tone]">
                <span></span>
                <strong>{{ step.title }}</strong>
                <small>{{ formatDate(step.time) }}</small>
                <p>{{ step.detail || "-" }}</p>
              </div>
            </div>
            <form class="editor-grid" @submit.prevent="saveAfterSale(selectedAfterSale)">
              <label><span>售后状态</span><select v-model="afterSaleForm.status"><option>申请售后</option><option>审核中</option><option>已退款</option><option>已拒绝</option><option>已关闭</option></select></label>
              <label><span>退款金额（元）</span><input v-model.number="afterSaleForm.refundAmount" type="number" min="0" step="0.01"></label>
              <label v-if="afterSaleForm.status === '已退款' && ['wechat', 'balance'].includes(String(selectedAfterSale.payMode || '').toLowerCase()) && ['paid', 'partial_refunded'].includes(selectedAfterSale.payStatus)" class="wide switch">
                <input v-model="afterSaleForm.skipAutoRefund" type="checkbox">
                <span>仅登记状态（已在微信商户平台/线下手动退过款，不再重复发起退款）</span>
              </label>
              <label class="wide"><span>售后原因</span><input v-model="afterSaleForm.reason" placeholder="如用户申请退款、商品异常"></label>
              <label class="wide"><span>处理备注</span><textarea v-model="afterSaleForm.note" rows="4"></textarea></label>
              <div class="drawer-actions wide">
                <button type="button" class="secondary-action" @click="closeDrawer('afterSale')">关闭</button>
                <button v-if="hasPermission('afterSale.write')" class="primary-action" type="submit">保存</button>
                <div v-else class="permission-note">当前角色仅可查看售后记录。</div>
              </div>
            </form>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'inventory'" class="list-workspace">
          <article class="panel-card data-panel">
            <div class="panel-toolbar">
              <input v-model="filters.inventoryKeyword" class="line-input" aria-label="搜索库存流水" placeholder="商品、订单号、类型、备注" @keydown.enter="resetPageAndLoad('inventory', loadInventoryLogs)">
              <button class="secondary-action small" type="button" @click="resetPageAndLoad('inventory', loadInventoryLogs)">筛选</button>
              <button v-if="hasPermission('export.read')" class="secondary-action small" type="button" @click="exportInventoryLogs">{{ exportScopeLabel }}</button>
              <button v-if="hasPermission('inventory.write')" class="primary-action small" type="button" @click="openInventoryDrawer">调库</button>
            </div>
            <div class="table-wrap">
              <table>
                <caption>库存变化流水</caption>
                <thead><tr><th scope="col">时间</th><th scope="col">商品</th><th scope="col">类型</th><th scope="col">数量</th><th scope="col">库存变化</th><th scope="col">订单/备注</th></tr></thead>
                <tbody>
                  <tr v-for="log in state.inventoryLogs" :key="log._id">
                    <td>{{ formatDate(log.createdAt) }}</td>
                    <td><strong>{{ log.itemName || log.itemId || "-" }}</strong><small>{{ log.collection }}</small></td>
                    <td>{{ log.type || "-" }}</td>
                    <td>{{ log.quantity }}</td>
                    <td>{{ log.beforeStock }} → {{ log.afterStock }}</td>
                    <td><small>{{ log.orderNo || log.note || "-" }}</small></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <EmptyState v-if="state.inventoryLogs.length === 0" :title="emptyTitle('inventory')" :hint="emptyHint('inventory')" :action-label="emptyActionLabel('inventory')" @action="handleEmptyAction('inventory')" />
            <div v-if="pageMetaFor('inventory').total > pageMetaFor('inventory').pageSize" class="pager">
              <span>{{ pageRangeText('inventory') }}</span>
              <button type="button" :disabled="pageMetaFor('inventory').page <= 1" @click="changePage('inventory', -1, loadInventoryLogs)">上一页</button>
              <button type="button" :disabled="pageMetaFor('inventory').page >= pageMetaFor('inventory').pageCount" @click="changePage('inventory', 1, loadInventoryLogs)">下一页</button>
            </div>
          </article>
          <div v-if="state.drawers.inventory" class="editor-drawer" role="dialog" aria-modal="true" aria-label="人工调整库存">
            <div class="editor-drawer-mask" @click="closeDrawer('inventory')"></div>
            <aside class="panel-card editor-panel drawer-panel">
            <div class="panel-title"><h2>人工调整库存</h2><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('inventory')">×</button></div>
            <form class="editor-grid" @submit.prevent="adjustInventory">
              <label>
                <span>类型</span>
                <select v-model="inventoryForm.collection" class="catalog-select-input" @change="onInventoryCollectionChange">
                  <option value="tea_products">茶叶</option>
                  <option value="drinks">堂饮茶单</option>
                </select>
              </label>
              <label>
                <span>商品</span>
                <select v-model="inventoryForm.id" class="catalog-select-input" required>
                  <option disabled value="">请选择商品</option>
                  <option
                    v-for="item in inventoryProductOptions"
                    :key="item.id"
                    :value="item.id"
                  >{{ item.name }}（库存 {{ item.stock ?? "-" }} · {{ item.id }}）</option>
                </select>
              </label>
              <p v-if="inventoryProductOptions.length === 0" class="field-inline-hint wide">暂无该类型商品，请先在商品中心创建。</p>
              <label><span>调整数量</span><input v-model.number="inventoryForm.delta" type="number" required placeholder="正数增加，负数减少"></label>
              <label class="wide"><span>原因</span><textarea v-model="inventoryForm.note" rows="4" placeholder="盘点、损耗、补货等"></textarea></label>
              <div class="drawer-actions wide">
                <button type="button" class="secondary-action" @click="closeDrawer('inventory')">取消</button>
                <button v-if="hasPermission('inventory.write')" class="primary-action" type="submit">确认调整</button>
                <div v-else class="permission-note">当前角色仅可查看库存流水。</div>
              </div>
            </form>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'reservations'" class="reservation-workspace">
          <div class="reservation-toolbar">
            <div v-if="state.reservationView === 'board'" class="calendar-strip" role="group" aria-label="预约日期范围">
              <button type="button" aria-label="前 7 天" :disabled="!canShiftReservationBackward" @click="shiftReservationRange(-1)">‹</button>
              <strong>{{ reservationRangeLabel }}</strong>
              <button type="button" aria-label="后 7 天" @click="shiftReservationRange(1)">›</button>
              <button type="button" class="strip-today" @click="resetReservationRangeToday">今天起</button>
            </div>
            <div class="reservation-view-tabs" role="tablist" aria-label="预约视图">
              <button type="button" role="tab" :aria-selected="state.reservationView === 'board'" :class="['order-biz-tab', { active: state.reservationView === 'board' }]" @click="switchReservationView('board')">排期看板</button>
              <button type="button" role="tab" :aria-selected="state.reservationView === 'list'" :class="['order-biz-tab', { active: state.reservationView === 'list' }]" @click="switchReservationView('list')">全部记录</button>
            </div>
            <input v-if="state.reservationView === 'list'" v-model="filters.reservationKeyword" class="line-input" aria-label="搜索茶室预约" placeholder="茶室 / 姓名 / 手机 / 单号" @keydown.enter.prevent="resetPageAndLoad('reservations', loadReservations)">
            <div class="reservation-toolbar-more">
              <button class="ghost-button small" type="button" @click="resetPageAndLoad('reservations', loadReservations)">刷新</button>
              <button v-if="hasPermission('export.read')" class="ghost-button small" type="button" @click="exportReservations">导出</button>
              <button v-if="hasPermission('settings.read')" class="ghost-button small" type="button" @click="switchTab('settings')">预约设置</button>
            </div>
          </div>

          <div class="reservation-summary" v-if="state.reservationView === 'board' && reservationDayStats.total > 0">
            <span>当日共 <strong>{{ reservationDayStats.total }}</strong> 单</span>
            <span v-if="reservationDayStats.pendingPay">待支付 <strong>{{ reservationDayStats.pendingPay }}</strong></span>
            <span v-if="reservationDayStats.confirmed">已确认 <strong>{{ reservationDayStats.confirmed }}</strong></span>
            <span v-if="reservationDayStats.completed">已完成 <strong>{{ reservationDayStats.completed }}</strong></span>
            <span v-if="reservationDayStats.noshow">未到店 <strong>{{ reservationDayStats.noshow }}</strong></span>
          </div>

          <!-- 排期看板：周表格为主视图 -->
          <div v-if="state.reservationView === 'board'" class="reservation-board">
            <div class="reservation-week-table">
              <div class="week-table-head">
                <div class="week-time-col">时段</div>
                <div
                  v-for="day in reservationWeekDays"
                  :key="day"
                  class="week-day-col"
                  :class="{ today: day === todayKeyStr }"
                >{{ weekDayLabel(day) }} {{ day.slice(5) }}</div>
              </div>
              <div v-for="row in reservationWeekTable" :key="row.time" class="week-table-row">
                <div class="week-time-col mono-time">{{ row.time }}</div>
                <div
                  v-for="cell in row.cells"
                  :key="cell.day"
                  class="week-cell"
                  :class="{
                    busy: !!cell.record,
                    completed: statusTone(cell.record?.status) === 'complete',
                    today: cell.day === todayKeyStr
                  }"
                  role="button"
                  tabindex="0"
                  @click="openReservationSlot(cell)"
                  @keydown.enter.prevent="openReservationSlot(cell)"
                >
                  <template v-if="cell.record">
                    <span class="week-cell-name">{{ maskName(cell.record.name || cell.record.customerName) || '访客' }}</span>
                    <span :class="['status-pill', statusTone(cell.record.status)]">{{ cell.record.status || '—' }}</span>
                  </template>
                  <span v-else class="week-cell-free">—</span>
                </div>
              </div>
              <p v-if="!reservationWeekTable.length" class="timeline-empty">暂无预约时段，请先在「预约计价」配置可约时段。</p>
            </div>
            <p class="board-tip">点击格子查看并处理预约 · 默认从今天起连续 7 天 · 箭头切换日期范围</p>
          </div>

          <!-- 全部记录：列表视图 -->
          <div v-else class="reservation-list-view">
            <div class="reservation-status-tabs" role="tablist" aria-label="预约状态">
              <button type="button" role="tab" :aria-selected="!filters.reservationStatus" :class="['order-biz-tab', { active: !filters.reservationStatus }]" @click="setReservationStatusFilter('')">全部</button>
              <button type="button" role="tab" :aria-selected="filters.reservationStatus === '待支付'" :class="['order-biz-tab', { active: filters.reservationStatus === '待支付' }]" @click="setReservationStatusFilter('待支付')">待支付</button>
              <button type="button" role="tab" :aria-selected="filters.reservationStatus === '已确认'" :class="['order-biz-tab', { active: filters.reservationStatus === '已确认' }]" @click="setReservationStatusFilter('已确认')">已确认</button>
              <button type="button" role="tab" :aria-selected="filters.reservationStatus === '已完成'" :class="['order-biz-tab', { active: filters.reservationStatus === '已完成' }]" @click="setReservationStatusFilter('已完成')">已完成</button>
              <button type="button" role="tab" :aria-selected="filters.reservationStatus === '已取消'" :class="['order-biz-tab', { active: filters.reservationStatus === '已取消' }]" @click="setReservationStatusFilter('已取消')">已取消</button>
            </div>
            <div class="table-wrap reservation-table-wrap">
              <table class="reservation-table">
                <caption class="sr-only">预约列表</caption>
                <thead>
                  <tr>
                    <th scope="col">状态</th>
                    <th scope="col">日期</th>
                    <th scope="col">时段</th>
                    <th scope="col">茶室</th>
                    <th scope="col">客户</th>
                    <th scope="col">人数</th>
                    <th scope="col">金额</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="record in reservationTableRows"
                    :key="record._id"
                    :class="{ selected: state.selectedReservationId === record._id }"
                    tabindex="0"
                    role="button"
                    :aria-selected="state.selectedReservationId === record._id"
                    @click="selectReservation(record)"
                    @keydown.enter.prevent="selectReservation(record)"
                  >
                    <td><span :class="['status-pill', statusTone(record.status)]">{{ record.status || '—' }}</span></td>
                    <td>{{ (record.day || record.date || '').slice(0, 10) }}</td>
                    <td><strong class="mono-time">{{ reservationSlotLabel(record) }}</strong></td>
                    <td>{{ record.roomName || record.room || '—' }}</td>
                    <td>
                      <strong>{{ maskName(record.name || record.customerName) || '访客' }}</strong>
                      <small v-if="record.phone || record.mobile">{{ maskPhone(record.phone || record.mobile) }}</small>
                    </td>
                    <td>{{ record.people || record.count || '—' }}</td>
                    <td>¥{{ money(record.total != null ? record.total : record.price) }}</td>
                  </tr>
                </tbody>
              </table>
              <EmptyState
                v-if="reservationTableRows.length === 0"
                :title="emptyTitle('reservations')"
                :hint="emptyHint('reservations')"
                action-label="去设置"
                @action="switchTab('settings')"
              />
            </div>
            <div v-if="pageMetaFor('reservations').total > pageMetaFor('reservations').pageSize" class="pager">
              <span>{{ pageRangeText('reservations') }}</span>
              <button type="button" :disabled="pageMetaFor('reservations').page <= 1" @click="changePage('reservations', -1, loadReservations)">上一页</button>
              <button type="button" :disabled="pageMetaFor('reservations').page >= pageMetaFor('reservations').pageCount" @click="changePage('reservations', 1, loadReservations)">下一页</button>
            </div>
          </div>

          <!-- 预约详情抽屉 -->
          <div v-if="state.reservationDrawerOpen && selectedReservation" class="editor-drawer" role="dialog" aria-modal="true" aria-label="预约详情">
            <div class="editor-drawer-mask" @click="closeReservationDrawer"></div>
            <aside class="panel-card detail-panel drawer-panel reservation-detail-pane">
              <div class="panel-title">
                <h2>预约详情</h2>
                <span :class="['status-pill', statusTone(selectedReservation.status)]">{{ selectedReservation.status || '—' }}</span>
                <button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeReservationDrawer">×</button>
              </div>
              <p class="reservation-task-hint">{{ reservationPrimaryHint(selectedReservation) }}</p>
              <div v-if="hasPermission('reservation.write') && reservationAdminActions(selectedReservation).length" class="action-row reservation-primary-actions">
                <button
                  v-for="action in reservationAdminActions(selectedReservation)"
                  :key="`side-${action.key}`"
                  :class="action.kind === 'danger' ? 'danger-action' : (action.key === 'complete' ? 'primary-action' : 'secondary-action')"
                  type="button"
                  @click="runReservationAction(action)"
                >{{ action.label }}</button>
              </div>
              <DetailRow label="茶室" :value="selectedReservation.roomName || selectedReservation.room || selectedReservation.storeName || '-'" />
              <DetailRow label="客户" :value="maskName(selectedReservation.name || selectedReservation.customerName) || '-'" />
              <DetailRow label="电话" :value="maskPhone(selectedReservation.phone || selectedReservation.mobile) || '-'" />
              <DetailRow label="日期" :value="selectedReservation.day || selectedReservation.date || '-'" />
              <DetailRow label="时段" :value="reservationSlotLabel(selectedReservation)" />
              <DetailRow label="人数" :value="selectedReservation.people || selectedReservation.count || '-'" />
              <DetailRow label="支付" :value="reservationPayLabel(selectedReservation)" />
              <DetailRow label="金额" :value="selectedReservation.total != null || selectedReservation.price != null ? `¥${money(selectedReservation.total != null ? selectedReservation.total : selectedReservation.price)}` : '-'" />
              <DetailRow label="单号" :value="selectedReservation.reservationNo || selectedReservation._id || '-'" />
              <div class="record-timeline" v-if="recordTimeline(selectedReservation).length">
                <h3>预约时间线</h3>
                <div v-for="step in recordTimeline(selectedReservation)" :key="`${step.title}-${formatDate(step.time)}`" :class="['timeline-step', step.tone]">
                  <span></span>
                  <strong>{{ step.title }}</strong>
                  <small>{{ formatDate(step.time) }}</small>
                  <p>{{ step.detail || "-" }}</p>
                </div>
              </div>
              <div v-if="!hasPermission('reservation.write')" class="permission-note">当前角色仅可查看预约。</div>
              <p v-else-if="!reservationAdminActions(selectedReservation).length" class="permission-note">当前为终态或无可操作项。</p>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'signups'" class="list-workspace">
          <article class="panel-card data-panel">
            <div class="panel-toolbar">
              <select v-model="filters.signupStatus" class="line-input" aria-label="筛选报名状态" @change="resetPageAndLoad('signups', loadSignups)">
                <option value="">全部状态</option><option>待确认</option><option>已确认</option><option>已到场</option><option>未到场</option><option>已完成</option><option>已取消</option>
              </select>
              <input v-model="filters.signupKeyword" class="line-input" aria-label="搜索活动报名" placeholder="活动、姓名、手机号" @keydown.enter="resetPageAndLoad('signups', loadSignups)">
              <button v-if="hasPermission('export.read')" class="secondary-action small" type="button" @click="exportSignups">{{ exportScopeLabel }}</button>
            </div>
            <div class="record-list">
              <button
                v-for="record in state.signups"
                :key="record._id"
                :class="['record-row', { selected: state.selectedSignupId === record._id }]"
                type="button"
                @click="selectSignup(record)"
              >
                <strong><span>{{ record.eventTitle || record.title || record.name || "记录" }}</span><em>{{ record.day || record.date || formatDate(record.createdAt) }}</em></strong>
                <span class="record-meta">
                  <span>{{ maskName(record.name || record.customerName) || "访客" }}</span>
                  <i :class="['record-status', statusTone(record.status)]">{{ record.status }}</i>
                </span>
              </button>
              <EmptyState v-if="state.signups.length === 0" :title="emptyTitle('signups')" :hint="emptyHint('signups')" :action-label="emptyActionLabel('signups')" @action="handleEmptyAction('signups')" />
            </div>
            <div v-if="pageMetaFor('signups').total > pageMetaFor('signups').pageSize" class="pager">
              <span>{{ pageRangeText('signups') }}</span>
              <button type="button" :disabled="pageMetaFor('signups').page <= 1" @click="changePage('signups', -1, loadSignups)">上一页</button>
              <button type="button" :disabled="pageMetaFor('signups').page >= pageMetaFor('signups').pageCount" @click="changePage('signups', 1, loadSignups)">下一页</button>
            </div>
          </article>
          <div v-if="state.drawers.signup && selectedSignup" class="editor-drawer" role="dialog" aria-modal="true" aria-label="报名详情">
            <div class="editor-drawer-mask" @click="closeDrawer('signup')"></div>
            <aside class="panel-card detail-panel drawer-panel">
              <div class="panel-title"><h2>报名详情</h2><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('signup')">×</button></div>
              <DetailRow label="活动" :value="selectedSignup.eventTitle || selectedSignup.title || '-'" />
              <DetailRow label="客户" :value="maskName(selectedSignup.name || selectedSignup.customerName) || '-'" />
              <DetailRow label="电话" :value="maskPhone(selectedSignup.phone || selectedSignup.mobile) || '-'" />
              <DetailRow label="状态" :value="selectedSignup.status || '-'" />
              <div class="record-timeline" v-if="recordTimeline(selectedSignup).length">
                <h3>报名时间线</h3>
                <div v-for="step in recordTimeline(selectedSignup)" :key="`${step.title}-${formatDate(step.time)}`" :class="['timeline-step', step.tone]">
                  <span></span>
                  <strong>{{ step.title }}</strong>
                  <small>{{ formatDate(step.time) }}</small>
                  <p>{{ step.detail || "-" }}</p>
                </div>
              </div>
              <div v-if="hasPermission('signup.write')" class="action-row">
                <button class="secondary-action" type="button" @click="updateRecord('signup', selectedSignup._id, '已确认')">确认</button>
                <button class="secondary-action" type="button" @click="checkInSignup(selectedSignup, '已到场')">到场核销</button>
                <button class="secondary-action" type="button" @click="checkInSignup(selectedSignup, '未到场')">未到场</button>
                <button class="secondary-action" type="button" @click="updateRecord('signup', selectedSignup._id, '已完成')">完成</button>
                <button class="danger-action" type="button" @click="updateRecord('signup', selectedSignup._id, '已取消')">取消</button>
              </div>
              <div v-else class="permission-note">当前角色仅可查看报名。</div>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'customers'" class="list-workspace member-workspace">
          <div class="member-overview" aria-label="会员概览">
            <article><span>会员总数</span><strong>{{ numberText(state.customerSummary.totalMembers) }}</strong><small>位已开通会员</small></article>
            <article><span>储值总余额</span><strong>¥{{ money(state.customerSummary.totalBalance) }}</strong><small>本金与赠送余额合计</small></article>
            <article><span>本月充值</span><strong>¥{{ money(state.customerSummary.monthRecharge) }}</strong><small>仅统计已支付本金</small></article>
          </div>
          <article class="panel-card data-panel">
            <div class="panel-toolbar">
              <input v-model="filters.customerKeyword" class="line-input" aria-label="搜索会员" placeholder="姓名、手机号或会员卡号" @keydown.enter="resetPageAndLoad('customers', loadCustomers)">
              <button v-if="hasPermission('export.read')" class="secondary-action small" type="button" @click="exportCustomers">{{ exportScopeLabel }}</button>
            </div>
            <div class="record-list">
              <button v-for="customer in state.customers" :key="customer.id" :class="['record-row', { selected: state.drawers.customer && state.selectedCustomerId === customer.id }]" type="button" @click="selectCustomer(customer)">
                <strong><span>{{ customerDisplayName(customer) }}</span><em>{{ customerLevel(customer) }}</em></strong>
                <span class="record-meta">
                  <span>余额 ¥{{ money(customer.balance) }} · 累计消费 ¥{{ money(customerSpend(customer)) }}</span>
                  <i class="record-status neutral">{{ customer.orders || 0 }} 笔消费</i>
                </span>
              </button>
              <EmptyState v-if="state.customers.length === 0" title="暂无会员" hint="顾客在小程序开通会员后会出现在这里。" :action-label="emptyActionLabel('customers')" @action="handleEmptyAction('customers')" />
            </div>
            <div v-if="pageMetaFor('customers').total > pageMetaFor('customers').pageSize" class="pager">
              <span>{{ pageRangeText('customers') }}</span>
              <button type="button" :disabled="pageMetaFor('customers').page <= 1" @click="changePage('customers', -1, loadCustomers)">上一页</button>
              <button type="button" :disabled="pageMetaFor('customers').page >= pageMetaFor('customers').pageCount" @click="changePage('customers', 1, loadCustomers)">下一页</button>
            </div>
          </article>
          <div v-if="state.drawers.customer && selectedCustomer" class="editor-drawer" role="dialog" aria-modal="true" aria-label="会员详情">
            <div class="editor-drawer-mask" @click="closeDrawer('customer')"></div>
            <aside class="panel-card detail-panel drawer-panel">
            <div class="panel-title"><h2>会员详情</h2><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('customer')">×</button></div>
            <DetailRow label="会员" :value="customerDisplayName(selectedCustomer)" />
            <DetailRow label="等级" :value="customerLevel(selectedCustomer)" />
            <DetailRow label="会员卡号" :value="selectedCustomer.cardNo || '-'" />
            <DetailRow label="手机号" :value="maskPhone(selectedCustomer.phone) || '-'" />
            <DetailRow label="储值余额" :value="`¥${money(selectedCustomer.balance)}`" />
            <div class="member-balance-split">
              <span><small>本金余额</small><strong>¥{{ money(selectedCustomer.principalBalance) }}</strong></span>
              <span><small>赠送余额</small><strong>¥{{ money(selectedCustomer.bonusBalance) }}</strong></span>
            </div>
            <DetailRow label="累计消费" :value="`¥${money(customerSpend(selectedCustomer))}`" />
            <DetailRow label="积分" :value="selectedCustomer.points || 0" />
            <DetailRow label="加入时间" :value="formatDate(selectedCustomer.joinedAt)" />
            <DetailRow label="最近活跃" :value="formatDate(customerLatestAt(selectedCustomer))" />
            <div class="record-timeline" v-if="memberTimeline(selectedCustomer).length">
              <h3>最近记录</h3>
              <div v-for="step in memberTimeline(selectedCustomer)" :key="`${step.title}-${formatDate(step.time)}`" :class="['timeline-step', step.tone]">
                <span></span>
                <strong>{{ step.title }}</strong>
                <small>{{ formatDate(step.time) }}</small>
                <p>{{ step.detail }}</p>
              </div>
            </div>
            <div v-else class="privacy-note">暂无充值或消费记录。</div>
            <div class="privacy-note">扣减 / 增加余额会写入会员余额明细与审计日志，支持财务全量流水对账。</div>
            <div class="action-row">
              <button v-if="hasPermission('customers.write')" class="primary-action" type="button" @click="adjustMemberBalance">余额调整</button>
              <button class="secondary-action" type="button" @click="openMemberFullLedger(selectedCustomer)">查看全部流水</button>
              <button v-if="hasPermission('export.read')" class="secondary-action" type="button" @click="exportCustomerData(selectedCustomer)">导出会员数据</button>
              <button v-if="hasPermission('privacy.delete')" class="danger-action" type="button" @click="deleteCustomerData(selectedCustomer)">删除个人数据</button>
            </div>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'recharges'" class="list-workspace">
          <div class="member-overview" aria-label="充值概览">
            <article><span>累计充值</span><strong>¥{{ money((state.rechargeSummary?.totalRechargeFen || 0) / 100) }}</strong><small>{{ state.rechargeSummary?.paidCount || 0 }} 笔已支付</small></article>
            <article><span>本月充值</span><strong>¥{{ money((state.rechargeSummary?.monthRechargeFen || 0) / 100) }}</strong><small>仅统计已支付本金</small></article>
            <article><span>微信支付充值</span><strong>¥{{ money((state.rechargeSummary?.wechatRechargeFen || 0) / 100) }}</strong><small>带微信支付单号的充值</small></article>
            <article><span>潜在冻结</span><strong>¥{{ money((state.rechargeSummary?.frozenPendingFen || 0) / 100) }}</strong><small>微信已支付但发货未同步</small></article>
          </div>
          <article class="panel-card data-panel">
            <div class="panel-toolbar">
              <select v-model="filters.rechargeStatus" class="line-select" aria-label="充值状态" @change="resetPageAndLoad('recharges', loadRecharges)">
                <option value="">全部状态</option>
                <option value="paid">已支付</option>
                <option value="pending">待支付</option>
                <option value="refunded">已退款</option>
                <option value="failed">失败</option>
                <option value="exception">异常</option>
              </select>
              <input v-model="filters.rechargeKeyword" class="line-input" aria-label="搜索充值记录" placeholder="单号、微信单号、方案、会员姓名或手机号" @keydown.enter="resetPageAndLoad('recharges', loadRecharges)">
              <button class="secondary-action small" type="button" @click="resetPageAndLoad('recharges', loadRecharges)">搜索</button>
              <button v-if="hasPermission('export.read')" class="secondary-action small" type="button" @click="exportRecharges">{{ exportScopeLabel }}</button>
            </div>
            <div class="record-list">
              <button v-for="row in state.recharges" :key="row._id" type="button" class="record-row" @click="selectRecharge(row)">
                <strong><span>{{ row.planTitle || '充值' }}</span><em>¥{{ money(rechargeAmountYuan(row)) }}</em></strong>
                <span class="record-meta">
                  <span>{{ formatDate(row.paidAt || row.createdAt) }} · {{ rechargeMemberLabel(row) }} · {{ rechargePayLabel(row) }}</span>
                  <i :class="['record-status', rechargeStatusLabel(row).tone]">{{ rechargeStatusLabel(row).text }}</i>
                  <i v-if="row.transactionId && row.payStatus === 'paid'" :class="['record-status', rechargeShippingLabel(row).tone]">{{ rechargeShippingLabel(row).text }}</i>
                </span>
              </button>
              <EmptyState v-if="state.recharges.length === 0" title="暂无充值记录" hint="会员在小程序充值后，记录会出现在这里，可用于核对微信支付与资金结算。" :action-label="emptyActionLabel('recharges')" @action="handleEmptyAction('recharges')" />
            </div>
            <div v-if="pageMetaFor('recharges').total > pageMetaFor('recharges').pageSize" class="pager">
              <span>{{ pageRangeText('recharges') }}</span>
              <button type="button" :disabled="pageMetaFor('recharges').page <= 1" @click="changePage('recharges', -1, loadRecharges)">上一页</button>
              <button type="button" :disabled="pageMetaFor('recharges').page >= pageMetaFor('recharges').pageCount" @click="changePage('recharges', 1, loadRecharges)">下一页</button>
            </div>
          </article>
          <div v-if="state.drawers.recharge && selectedRecharge" class="editor-drawer" role="dialog" aria-modal="true" aria-label="充值详情">
            <div class="editor-drawer-mask" @click="closeDrawer('recharge')"></div>
            <aside class="panel-card detail-panel drawer-panel">
              <div class="panel-title"><h2>充值详情</h2><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('recharge')">×</button></div>
              <DetailRow label="单号" :value="selectedRecharge.orderNo || '-'" />
              <DetailRow label="会员" :value="rechargeMemberLabel(selectedRecharge)" />
              <DetailRow label="方案" :value="selectedRecharge.planTitle || '-'" />
              <DetailRow label="充值本金" :value="`¥${money((selectedRecharge.principalFen || 0) / 100)}`" />
              <DetailRow label="赠送" :value="`¥${money((selectedRecharge.bonusFen || 0) / 100)}`" />
              <DetailRow label="实付" :value="`¥${money(rechargeAmountYuan(selectedRecharge))}`" />
              <DetailRow label="支付方式" :value="rechargePayLabel(selectedRecharge)" />
              <DetailRow label="微信支付单号" :value="selectedRecharge.transactionId || '-'" />
              <DetailRow label="支付时间" :value="formatDate(selectedRecharge.paidAt)" />
              <DetailRow label="创建时间" :value="formatDate(selectedRecharge.createdAt)" />
              <DetailRow label="状态" :value="rechargeStatusLabel(selectedRecharge).text" />
              <DetailRow label="发货信息同步" :value="rechargeShippingLabel(selectedRecharge).text" />
              <p v-if="selectedRecharge.wxShippingError && selectedRecharge.wxShippingUploaded !== true" class="privacy-note">同步失败原因：{{ selectedRecharge.wxShippingError }}</p>
              <p v-if="selectedRecharge.transactionId && selectedRecharge.payStatus === 'paid' && selectedRecharge.wxShippingUploaded !== true && !selectedRecharge.wxShippingSkip" class="privacy-note">该笔为微信已支付但发货信息未同步：资金仍在微信侧结算周期外。系统看门狗每 10 分钟自动补传，无需手工处理。</p>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'content'" class="list-workspace">
          <article class="panel-card data-panel">
            <div class="panel-toolbar">
              <span class="module-kicker">首页轮播</span>
              <button v-if="hasPermission('content.write')" class="secondary-action small icon-action" type="button" @click="resetContent"><Plus :size="15" :stroke-width="1.8" /> 新建轮播</button>
            </div>
            <div class="record-list with-images">
              <button v-for="item in state.contentItems" :key="item.key" :class="{ selected: state.selectedContentKey === item.key }" type="button" @click="editContent(item)">
                <img v-if="displayImage(item.image)" :src="displayImage(item.image)" alt="">
                <span><strong>{{ item.title || item.key }} <em>{{ item.visible === false ? "停用" : "启用" }}</em></strong><small>{{ item.subtitle || item.type }}</small></span>
              </button>
              <EmptyState v-if="state.contentItems.length === 0" :title="emptyTitle('content')" :hint="emptyHint('content')" :action-label="emptyActionLabel('content')" @action="handleEmptyAction('content')" />
            </div>
          </article>
          <div v-if="state.drawers.content" class="editor-drawer" role="dialog" aria-modal="true" aria-label="内容编辑">
            <div class="editor-drawer-mask" @click="closeDrawer('content')"></div>
            <aside class="panel-card editor-panel drawer-panel">
            <div class="panel-title"><h2>内容编辑</h2><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('content')">×</button></div>
            <form class="editor-grid" @submit.prevent="saveContent">
              <label><span>Key</span><input v-model="forms.content.key" required></label>
              <label>
                <span>类型</span>
                <select v-model="forms.content.type" class="catalog-select-input" required>
                  <option v-for="opt in CONTENT_TYPE_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
              </label>
              <label><span>标题</span><input v-model="forms.content.title"></label>
              <label><span>副标题</span><input v-model="forms.content.subtitle"></label>
              <label class="wide"><span>图片 URL</span><input v-model="forms.content.image"></label>
              <label class="file-picker wide">
                <span>上传图片 · 建议 1500 × 800 px（15:8）</span>
                <Upload :size="17" :stroke-width="1.8" />
                <input accept="image/*" type="file" @change="uploadFormImage('content', $event)">
                <em>{{ uploadState.content || "主体尽量居中，其他比例在小程序首页会被裁切" }}</em>
              </label>
              <label class="wide"><span>摘要</span><textarea v-model="forms.content.summary" rows="4"></textarea></label>
              <label><span>排序</span><input v-model.number="forms.content.sort" type="number" min="0"></label>
              <label class="switch"><input v-model="forms.content.visible" type="checkbox"> 启用</label>
              <div class="drawer-actions wide">
                <button type="button" class="secondary-action" @click="closeDrawer('content')">取消</button>
                <button v-if="hasPermission('content.write')" class="primary-action" type="submit">保存内容</button>
                <button v-if="hasPermission('content.write')" class="danger-action" type="button" @click="deleteContent(forms.content)">停用内容</button>
                <div v-else class="permission-note">当前角色仅可查看内容。</div>
              </div>
            </form>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'finance'" class="finance-workspace" aria-label="财务报表">
          <div class="finance-toolbar panel-card">
            <div class="finance-subtabs" role="tablist" aria-label="财务报表类型">
              <button
                type="button"
                role="tab"
                :aria-selected="financeState.subTab === 'overview'"
                :class="['order-biz-tab', { active: financeState.subTab === 'overview' }]"
                @click="switchFinanceSubTab('overview')"
              >月度总勾稽</button>
              <button
                type="button"
                role="tab"
                :aria-selected="financeState.subTab === 'members'"
                :class="['order-biz-tab', { active: financeState.subTab === 'members' }]"
                @click="switchFinanceSubTab('members')"
              >会员信息表</button>
              <button
                type="button"
                role="tab"
                :aria-selected="financeState.subTab === 'cashbook'"
                :class="['order-biz-tab', { active: financeState.subTab === 'cashbook' }]"
                @click="switchFinanceSubTab('cashbook')"
              >出纳日记账（微信小程序）</button>
              <button
                type="button"
                role="tab"
                :aria-selected="financeState.subTab === 'ledger'"
                :class="['order-biz-tab', { active: financeState.subTab === 'ledger' }]"
                @click="switchFinanceSubTab('ledger')"
              >钱包全量流水</button>
            </div>

            <div v-if="financeState.subTab === 'overview'" class="finance-controls">
              <label class="finance-inline-field">
                <span>对账月份</span>
                <input v-model="financeState.overviewMonth" type="month" @change="loadFinanceOverview">
              </label>
              <button type="button" class="ghost-button small" @click="loadFinanceOverview">刷新</button>
              <button type="button" class="primary-action small" :disabled="financeState.exporting" @click="exportCurrentFinanceXlsx">
                <Download :size="14" /> {{ financeState.exporting ? '导出中…' : '导出月度出纳+勾稽 (.xlsx)' }}
              </button>
            </div>

            <div v-else-if="financeState.subTab === 'members'" class="finance-controls-stack">
              <div class="finance-controls">
                <label class="finance-inline-field">
                  <span>开始日期</span>
                  <input v-model="financeState.memberStartDate" type="date" @change="loadMemberFinanceReport">
                </label>
                <label class="finance-inline-field">
                  <span>结束日期</span>
                  <input v-model="financeState.memberEndDate" type="date" @change="loadMemberFinanceReport">
                </label>
                <div class="finance-preset-group">
                  <button type="button" class="ghost-button small" @click="applyMemberFinancePreset('current')">本月</button>
                  <button type="button" class="ghost-button small" @click="applyMemberFinancePreset('prev')">上月</button>
                  <button type="button" class="ghost-button small" @click="applyMemberFinancePreset('last30')">近30天</button>
                  <button type="button" class="ghost-button small" @click="applyMemberFinancePreset('all')">全部</button>
                </div>
                <input v-model="financeState.memberKeyword" class="line-input finance-search" placeholder="搜会员 / 手机 / 卡号 / 产品">
                <button type="button" class="ghost-button small" @click="loadMemberFinanceReport">刷新</button>
                <button type="button" class="primary-action small" :disabled="financeState.exporting" @click="exportCurrentFinanceXlsx">
                  <Download :size="14" /> {{ financeState.exporting ? '导出中…' : '导出财务 Excel (.xlsx)' }}
                </button>
              </div>
            </div>

            <div v-else-if="financeState.subTab === 'cashbook'" class="finance-controls-stack">
              <div class="finance-controls">
                <label class="finance-inline-field">
                  <span>开始日期</span>
                  <input v-model="financeState.cashbookStartDate" type="date" @change="loadWechatCashbookReport({ useStoredOpening: true })">
                </label>
                <label class="finance-inline-field">
                  <span>结束日期</span>
                  <input v-model="financeState.cashbookEndDate" type="date" @change="loadWechatCashbookReport({ useStoredOpening: true })">
                </label>
                <div class="finance-preset-group">
                  <button type="button" class="ghost-button small" @click="applyCashbookDatePreset('current')">本月</button>
                  <button type="button" class="ghost-button small" @click="applyCashbookDatePreset('prev')">上月</button>
                  <button type="button" class="ghost-button small" @click="applyCashbookDatePreset('last30')">近30天</button>
                  <button type="button" class="ghost-button small" @click="applyCashbookDatePreset('last90')">近90天</button>
                </div>
                <label class="finance-inline-field">
                  <span>口径</span>
                  <select v-model="financeState.cashbookDateField" @change="loadWechatCashbookReport({ useStoredOpening: true })">
                    <option value="settlement">按预计到账日</option>
                    <option value="paid">按支付日期</option>
                  </select>
                </label>
                <button type="button" class="ghost-button small" @click="loadWechatCashbookReport({ useStoredOpening: true })">刷新</button>
                <button type="button" class="primary-action small" :disabled="financeState.exporting" @click="exportCurrentFinanceXlsx">
                  <Download :size="14" /> {{ financeState.exporting ? '导出中…' : '导出 Excel (.xlsx)' }}
                </button>
              </div>
              <div class="finance-controls finance-controls-secondary">
                <label class="finance-inline-field">
                  <span>期初结存</span>
                  <input v-model="financeState.cashbookOpeningBalance" type="number" step="0.01" class="finance-narrow-input" @change="loadWechatCashbookReport({ useStoredOpening: false })">
                </label>
                <button type="button" class="ghost-button small" :disabled="financeState.cashbookOpeningSaving" @click="saveCashbookOpeningBalance">
                  {{ financeState.cashbookOpeningSaving ? '保存中…' : '保存结存' }}
                </button>
                <select v-model="financeState.cashbookFilter" class="line-select finance-filter-select" aria-label="流水类型筛选">
                  <option value="all">全部流水</option>
                  <option value="recharge">会员充值</option>
                  <option value="order">零售与堂饮</option>
                  <option value="reservation_signup">茶室与活动</option>
                  <option value="refund">微信退款</option>
                  <option value="frozen">仅看潜在冻结</option>
                  <option value="missing_cost">仅看待补成本</option>
                </select>
                <input v-model="financeState.cashbookKeyword" class="line-input finance-search" placeholder="搜单号 / 微信单号 / 客户 / 产品">
                <button type="button" class="primary-action small" :disabled="financeState.syncingBills" @click="syncWechatBillsRange">
                  {{ financeState.syncingBills ? '同步中…' : '自动同步微信账单' }}
                </button>
                <button type="button" class="secondary-action small" @click="openBillReconcileModal">导入账单 CSV</button>
              </div>
            </div>

            <div v-else class="finance-controls">
              <span v-if="financeState.ledgerMemberLabel" class="finance-filter-pill">
                会员：{{ financeState.ledgerMemberLabel }}
                <button type="button" class="ghost-button small" @click="clearLedgerMemberFilter">×</button>
              </span>
              <select v-model="financeState.ledgerType" class="line-select finance-filter-select" @change="loadWalletLedger(true)">
                <option value="all">全部变动</option>
                <option value="recharge">会员充值</option>
                <option value="payment">余额消费</option>
                <option value="refund">退款退回</option>
                <option value="adjustment">后台手动调整</option>
              </select>
              <label class="finance-inline-field">
                <span>起</span>
                <input v-model="financeState.ledgerStartDate" type="date" @change="loadWalletLedger(true)">
              </label>
              <label class="finance-inline-field">
                <span>止</span>
                <input v-model="financeState.ledgerEndDate" type="date" @change="loadWalletLedger(true)">
              </label>
              <input v-model="financeState.ledgerKeyword" class="line-input finance-search" placeholder="会员 / 手机 / 卡号 / 单号 / 原因" @keydown.enter="loadWalletLedger(true)">
              <button type="button" class="ghost-button small" @click="loadWalletLedger(true)">查询</button>
              <button v-if="hasPermission('export.read')" type="button" class="primary-action small" @click="exportWalletLedger">
                <Download :size="14" /> 导出 CSV
              </button>
            </div>
          </div>

          <!-- ====== 页签 0：月度总勾稽（三表对平） ====== -->
          <template v-if="financeState.subTab === 'overview'">
            <template v-if="financeState.overviewReport">
              <div class="finance-reconcile-banner panel-card">
                <div class="finance-reconcile-status">
                  <span :class="['status-pill', financeState.overviewReport.checks.walletBalanced && financeState.overviewReport.checks.cashBridgeBalanced ? 'good' : 'warn']">
                    {{ financeState.overviewReport.checks.walletBalanced && financeState.overviewReport.checks.cashBridgeBalanced ? '三表勾稽已平账' : '发现勾稽差异，请核对' }}
                  </span>
                  <small>
                    对账月份：{{ financeMonthTitle(financeState.overviewReport.month) }} ·
                    微信现金流入（含充值）与权责经营营收（含余额核销）的差异即为「会员储值净增减」与「退款/手续费」，下表已自动拆平。
                  </small>
                </div>
                <div class="finance-reconcile-actions">
                  <button
                    v-if="financeState.overviewReport.wechatCash.potentialFrozenCount > 0"
                    type="button"
                    class="ghost-button small finance-warn-text"
                    @click="jumpToCashbookFilter('frozen', financeState.overviewReport.month)"
                  >潜在冻结 {{ financeState.overviewReport.wechatCash.potentialFrozenCount }} 笔（¥{{ money(financeState.overviewReport.wechatCash.potentialFrozenYuan) }}）→</button>
                  <button
                    v-if="financeState.overviewReport.accrualRevenue.missingCostCount > 0"
                    type="button"
                    class="ghost-button small finance-warn-text"
                    @click="jumpToCashbookFilter('missing_cost', financeState.overviewReport.month)"
                  >待补成本 {{ financeState.overviewReport.accrualRevenue.missingCostCount }} 笔 →</button>
                </div>
              </div>

              <div class="finance-overview-grid">
                <article class="panel-card finance-overview-card">
                  <header>
                    <span class="module-kicker">一 · 收付实现制</span>
                    <h3>微信现金流（对微信商户账单）</h3>
                  </header>
                  <dl class="finance-overview-list">
                    <div><dt>会员充值实收（本金）</dt><dd>¥{{ money(financeState.overviewReport.wechatCash.rechargeGrossYuan) }}</dd></div>
                    <div><dt>微信直付消费（零售/堂饮/茶室/活动）</dt><dd>¥{{ money(financeState.overviewReport.wechatCash.directConsumeGrossYuan) }}</dd></div>
                    <div><dt>微信收款毛总额</dt><dd><strong>¥{{ money(financeState.overviewReport.wechatCash.totalGrossInYuan) }}</strong></dd></div>
                    <div><dt>减：微信退款（毛退）</dt><dd class="finance-expense-text">-¥{{ money(financeState.overviewReport.wechatCash.totalRefundGrossYuan) }}</dd></div>
                    <div><dt>减：微信手续费净额（{{ financeState.overviewReport.feeRatePercent }}%）</dt><dd>-¥{{ money(financeState.overviewReport.wechatCash.feeNetYuan) }}</dd></div>
                    <div class="highlight-row"><dt>支付月微信净入账现金</dt><dd><strong>¥{{ money(financeState.overviewReport.wechatCash.netCashPaidYuan) }}</strong></dd></div>
                    <div><dt>预计到账月净入账（T+2 / T+10）</dt><dd>¥{{ money(financeState.overviewReport.wechatCash.netCashSettlementYuan) }}</dd></div>
                    <div><dt>跨月在途时间差</dt><dd>¥{{ money(financeState.overviewReport.wechatCash.settlementTimingDiffYuan) }}</dd></div>
                  </dl>
                  <button type="button" class="secondary-action small" @click="jumpToCashbookFilter('all', financeState.overviewReport.month)">查看出纳日记账明细</button>
                </article>

                <article class="panel-card finance-overview-card">
                  <header>
                    <span class="module-kicker">二 · 负债总账</span>
                    <h3>会员储值负债变动（对会员信息表）</h3>
                  </header>
                  <dl class="finance-overview-list">
                    <div><dt>期初总储值余额（{{ financeState.overviewReport.prevMonth }} 末）</dt><dd>¥{{ money(financeState.overviewReport.memberLiability.openingBalanceYuan) }}</dd></div>
                    <div><dt>加：本期新增额度（充值本金 ¥{{ money(financeState.overviewReport.memberLiability.rechargePrincipalYuan) }}）</dt><dd>+¥{{ money(financeState.overviewReport.memberLiability.actualCreditYuan) }}</dd></div>
                    <div><dt>减：本期会员余额消费（毛）</dt><dd>-¥{{ money(financeState.overviewReport.memberLiability.balanceConsumeGrossYuan) }}</dd></div>
                    <div><dt>加：余额消费原路退款</dt><dd>+¥{{ money(financeState.overviewReport.memberLiability.balanceRefundYuan) }}</dd></div>
                    <div class="highlight-row"><dt>期末总储值余额</dt><dd><strong>¥{{ money(financeState.overviewReport.memberLiability.closingBalanceYuan) }}</strong></dd></div>
                    <div><dt>其中：本金余额 / 赠送余额</dt><dd>¥{{ money(financeState.overviewReport.memberLiability.closingPrincipalYuan) }} / ¥{{ money(financeState.overviewReport.memberLiability.closingBonusYuan) }}</dd></div>
                    <div>
                      <dt>钱包勾稽差额（应为 ¥0）</dt>
                      <dd :class="financeState.overviewReport.checks.walletBalanced ? '' : 'finance-warn-text'">
                        ¥{{ money(financeState.overviewReport.checks.walletCloseDiff) }}
                        （{{ financeState.overviewReport.memberLiability.reconciliationDiffCount }} 人异常）
                      </dd>
                    </div>
                  </dl>
                  <div v-if="financeState.overviewReport.memberLiability.reconciliationDiffs?.length" class="finance-diff-list">
                    <button
                      v-for="d in financeState.overviewReport.memberLiability.reconciliationDiffs"
                      :key="`${d.memberId}-${d.month}`"
                      type="button"
                      class="ghost-button small finance-warn-text"
                      @click="jumpToMemberDiff(d)"
                    >{{ d.name }}{{ d.phone ? `(${d.phone})` : '' }} 差 ¥{{ money(d.diff) }} →</button>
                  </div>
                  <button type="button" class="secondary-action small" @click="switchFinanceSubTab('members')">查看会员信息表</button>
                </article>

                <article class="panel-card finance-overview-card">
                  <header>
                    <span class="module-kicker">三 · 权责发生制</span>
                    <h3>当月经营营收与毛利（对经营分析）</h3>
                  </header>
                  <dl class="finance-overview-list">
                    <div><dt>微信直付净消费（不含会员充值）</dt><dd>¥{{ money(financeState.overviewReport.accrualRevenue.wechatDirectNetYuan) }}</dd></div>
                    <div><dt>会员余额净消费（已核销储值）</dt><dd>¥{{ money(financeState.overviewReport.accrualRevenue.balanceConsumeNetYuan) }}</dd></div>
                    <div v-if="financeState.overviewReport.accrualRevenue.manualGrossYuan > 0"><dt>线下/手动单净消费</dt><dd>¥{{ money(financeState.overviewReport.accrualRevenue.manualNetYuan) }}</dd></div>
                    <div class="highlight-row"><dt>当月权责净消费营收合计</dt><dd><strong>¥{{ money(financeState.overviewReport.accrualRevenue.netRevenueYuan) }}</strong></dd></div>
                    <div><dt>减：茶叶成本 / 礼盒成本</dt><dd>-¥{{ money(financeState.overviewReport.accrualRevenue.teaCostYuan) }} / -¥{{ money(financeState.overviewReport.accrualRevenue.boxCostYuan) }}</dd></div>
                    <div class="highlight-row"><dt>估算毛利（净营收 - 商品成本）</dt><dd><strong>¥{{ money(financeState.overviewReport.accrualRevenue.estimatedGrossProfitYuan) }}</strong></dd></div>
                    <div><dt>待补成本笔数</dt><dd :class="financeState.overviewReport.accrualRevenue.missingCostCount > 0 ? 'finance-warn-text' : ''">{{ financeState.overviewReport.accrualRevenue.missingCostCount }} 笔</dd></div>
                  </dl>
                  <button type="button" class="secondary-action small" @click="switchFinanceSubTab('ledger')">查看钱包全量流水</button>
                </article>
              </div>
            </template>
            <EmptyState v-else title="暂无月度勾稽数据" hint="选择月份后点击刷新即可生成三表勾稽总览。" />
          </template>

          <!-- ====== 页签 1：会员信息表 ====== -->
          <template v-else-if="financeState.subTab === 'members'">
            <div v-if="displayedMemberFinanceReport" class="finance-kpi-grid">
              <article class="panel-card finance-kpi">
                <span>区间充值本金</span>
                <strong>¥{{ money(displayedMemberFinanceReport.summary.totalRechargePrincipal) }}</strong>
                <small>实际新增额度 ¥{{ money(displayedMemberFinanceReport.summary.totalActualCredit) }}</small>
              </article>
              <article class="panel-card finance-kpi">
                <span>区间会员消费</span>
                <strong>¥{{ money(displayedMemberFinanceReport.summary.totalConsumption) }}</strong>
                <small>
                  覆盖 {{ displayedMemberFinanceReport.summary.memberCount }} 位会员
                  <template v-if="financeState.memberKeyword.trim()">（已按关键词筛选）</template>
                </small>
              </article>
              <article class="panel-card finance-kpi">
                <span>区间茶叶 / 礼盒成本</span>
                <strong>¥{{ money(displayedMemberFinanceReport.summary.totalTeaCost) }} / ¥{{ money(displayedMemberFinanceReport.summary.totalBoxCost) }}</strong>
                <small v-if="displayedMemberFinanceReport.summary.missingCostCount > 0" class="finance-warn-text">尚有 {{ displayedMemberFinanceReport.summary.missingCostCount }} 笔待补成本（点格子可补录）</small>
                <small v-else>所有消费记录均已带成本</small>
              </article>
              <article class="panel-card finance-kpi">
                <span>期末总储值余额</span>
                <strong>¥{{ money(displayedMemberFinanceReport.summary.endingBalance) }}</strong>
                <small>本金 ¥{{ money(displayedMemberFinanceReport.summary.endingPrincipalBalance) }} · 赠送 ¥{{ money(displayedMemberFinanceReport.summary.endingBonusBalance) }}</small>
              </article>
            </div>

            <article class="panel-card finance-table-card">
              <div class="finance-table-note">
                <span>
                  区间：<strong>{{ financeState.memberStartDate }} 至 {{ financeState.memberEndDate }}</strong> · 网页展示紧凑概览（点任意行展开充值/消费明细并校准成本）；点「导出财务 Excel」仍生成按月横向合并表头。
                </span>
                <span v-if="displayedMemberFinanceReport && displayedMemberFinanceReport.summary.reconciliationDiffCount > 0" class="finance-warn-text">
                  · 注意：有 {{ displayedMemberFinanceReport.summary.reconciliationDiffCount }} 项余额勾稽差额（累计 ¥{{ money(displayedMemberFinanceReport.summary.reconciliationDiffTotal) }}）：
                  <button
                    v-for="d in (financeState.memberReport.reconciliationDiffs || []).slice(0, 6)"
                    :key="`diff-${d.memberId}-${d.month}`"
                    type="button"
                    class="finance-inline-link"
                    @click="openMemberFullLedger(d)"
                  >{{ d.name }}({{ d.month }} 差¥{{ money(d.diff) }})</button>
                </span>
                <span v-if="financeState.memberReport && financeState.memberReport.dataScope && financeState.memberReport.dataScope.truncated" class="finance-warn-text">
                  · 数据量已达单次读取上限（{{ financeState.memberReport.dataScope.maxRows }} 条，集合：{{ (financeState.memberReport.dataScope.truncatedCollections || []).join('、') }}），历史余额可能不完整。
                </span>
              </div>
              <div v-if="financeState.memberReport && filteredFinanceMembers.length" class="finance-table-scroll">
                <table class="finance-clean-table finance-member-overview-table">
                  <thead>
                    <tr>
                      <th class="cell-center" style="width: 56px;">编号</th>
                      <th>会员信息</th>
                      <th class="cell-num">区间充值（本金 / 增额）</th>
                      <th class="cell-num">区间消费</th>
                      <th class="cell-num">茶叶 / 礼盒成本</th>
                      <th class="cell-num">期末储值余额</th>
                      <th class="cell-center">对账状态</th>
                      <th class="cell-center" style="width: 112px;">明细</th>
                    </tr>
                  </thead>
                  <tbody>
                    <template v-for="entry in filteredFinanceMembers" :key="entry.member.memberId || entry.member.memberNo">
                      <tr
                        :class="['finance-member-row', { expanded: isMemberFinanceExpanded(entry.member), quiet: !entry.hasActivity && !(entry.endBalance && entry.endBalance.balance > 0) }]"
                        @click="toggleMemberFinanceDetail(entry.member)"
                      >
                        <td class="cell-center finance-muted-num">#{{ entry.member.memberNo }}</td>
                        <td>
                          <div class="finance-primary-cell">
                            <button
                              type="button"
                              class="finance-member-link"
                              title="点击查看该会员完整钱包流水"
                              @click.stop="openMemberFullLedger(entry.member)"
                            ><strong>{{ entry.member.name }}</strong></button>
                            <span v-if="entry.member.cardNo" class="finance-code-chip">{{ entry.member.cardNo }}</span>
                          </div>
                          <small class="finance-subdate">
                            {{ entry.member.phone || '未留手机号' }}
                            <template v-if="entry.member.joinedDate"> · 入会 {{ entry.member.joinedDate }}</template>
                          </small>
                        </td>
                        <td class="cell-num">
                          <div class="cell-strong">{{ entry.rechargePrincipal !== 0 ? `¥${money(entry.rechargePrincipal)}` : '—' }}</div>
                          <small v-if="entry.actualCredit !== 0" class="finance-subdate">实增 ¥{{ money(entry.actualCredit) }}</small>
                        </td>
                        <td class="cell-num">
                          <div class="cell-strong">{{ entry.consumptionTotal !== 0 ? `¥${money(entry.consumptionTotal)}` : '—' }}</div>
                          <small v-if="entry.consumptions.length" class="finance-subdate">共 {{ entry.consumptions.length }} 笔</small>
                        </td>
                        <td class="cell-num">
                          <div>
                            <template v-if="entry.teaCostTotal > 0 || entry.boxCostTotal > 0">
                              ¥{{ financeNumText(entry.teaCostTotal) || '0' }} / ¥{{ financeNumText(entry.boxCostTotal) || '0' }}
                            </template>
                            <span v-else class="finance-subdate">—</span>
                          </div>
                          <small v-if="entry.missingCostCount > 0" class="finance-warn-text">{{ entry.missingCostCount }} 笔待补</small>
                        </td>
                        <td class="cell-num">
                          <div class="cell-strong">{{ entry.endBalance ? `¥${money(entry.endBalance.balance)}` : '¥0' }}</div>
                          <small v-if="entry.endBalance" class="finance-subdate">
                            本 ¥{{ financeNumText(entry.endBalance.principalBalance) }} · 赠 ¥{{ financeNumText(entry.endBalance.bonusBalance) }}
                          </small>
                        </td>
                        <td class="cell-center">
                          <span v-if="entry.diffCount > 0" class="finance-tag-warn">差 ¥{{ financeNumText(entry.diffMax) }}</span>
                          <span v-else class="finance-tag-ok">已平</span>
                        </td>
                        <td class="cell-center">
                          <button
                            type="button"
                            class="ghost-button small"
                            @click.stop="toggleMemberFinanceDetail(entry.member)"
                          >{{ isMemberFinanceExpanded(entry.member) ? '收起 ▴' : `明细 (${entry.recharges.length + entry.consumptions.length}) ▾` }}</button>
                        </td>
                      </tr>

                      <!-- 展开后的清爽明细抽屉行 -->
                      <tr v-if="isMemberFinanceExpanded(entry.member)" class="finance-detail-tr">
                        <td colspan="8" class="finance-detail-td">
                          <div class="finance-detail-grid">
                            <div class="finance-detail-box">
                              <div class="finance-detail-head">
                                <strong>充值 / 增额记录（{{ entry.recharges.length }} 笔）</strong>
                                <button type="button" class="finance-inline-link" @click="openMemberFullLedger(entry.member)">查看全部钱包流水 →</button>
                              </div>
                              <table v-if="entry.recharges.length" class="finance-subtable">
                                <thead>
                                  <tr>
                                    <th>日期</th>
                                    <th>到账月份</th>
                                    <th class="cell-num">本金</th>
                                    <th class="cell-num">实增额度</th>
                                    <th class="cell-center">操作</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr v-for="rc in entry.recharges" :key="rc.overrideKey || rc.id">
                                    <td>{{ rc.rechargeDate }}</td>
                                    <td>{{ rc.settlementMonth }}</td>
                                    <td class="cell-num">¥{{ financeNumText(rc.rechargePrincipal) }}</td>
                                    <td class="cell-num cell-strong">¥{{ financeNumText(rc.actualCredit) }}</td>
                                    <td class="cell-center">
                                      <button
                                        v-if="!rc.isAdjustment"
                                        type="button"
                                        class="finance-cell-btn"
                                        @click="openFinanceOverrideModal('member_recharge', rc, { title: `${entry.member.name} · 校准到账月份`, hint: `充值日期 ${rc.rechargeDate}，系统按 T+2 推算为 ${rc.estimatedMonth}` })"
                                      >校准到账</button>
                                      <span v-else class="finance-subdate">调账</span>
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                              <p v-else class="finance-detail-empty">所选日期区间内无充值记录</p>
                            </div>

                            <div class="finance-detail-box">
                              <div class="finance-detail-head">
                                <strong>余额消费 / 退款记录（{{ entry.consumptions.length }} 笔）</strong>
                              </div>
                              <table v-if="entry.consumptions.length" class="finance-subtable">
                                <thead>
                                  <tr>
                                    <th>日期</th>
                                    <th>消费产品 / 单号</th>
                                    <th class="cell-num">金额</th>
                                    <th class="cell-num">茶 / 盒成本</th>
                                    <th class="cell-center">操作</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr v-for="cs in entry.consumptions" :key="cs.overrideKey || cs.sourceId">
                                    <td>{{ cs.date }}</td>
                                    <td class="col-product">
                                      <div>{{ cs.productSummary }}</div>
                                      <small v-if="cs.orderNo" class="finance-subdate mono-id">{{ cs.orderNo }}</small>
                                    </td>
                                    <td :class="['cell-num cell-strong', cs.amount < 0 ? 'finance-expense-text' : '']">¥{{ financeNumText(cs.amount) }}</td>
                                    <td class="cell-num">
                                      <span v-if="cs.teaCostYuan !== null || cs.boxCostYuan !== null">
                                        {{ cs.teaCostYuan !== null ? `¥${financeNumText(cs.teaCostYuan)}` : '—' }} / {{ cs.boxCostYuan !== null ? `¥${financeNumText(cs.boxCostYuan)}` : '—' }}
                                      </span>
                                      <span v-else-if="cs.costSource === 'missing'" class="finance-warn-text">待补</span>
                                      <span v-else class="finance-subdate">—</span>
                                    </td>
                                    <td class="cell-center">
                                      <button
                                        type="button"
                                        :class="['finance-cell-btn', { missing: cs.costSource === 'missing' }]"
                                        @click="openFinanceOverrideModal('member_consumption', cs, { title: `${entry.member.name} · 补录/校准消费成本`, hint: `${cs.date} · ¥${cs.amount}` })"
                                      >{{ cs.costSource === 'missing' ? '补录成本' : '校准' }}</button>
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                              <p v-else class="finance-detail-empty">所选日期区间内无消费记录</p>
                            </div>
                          </div>
                        </td>
                      </tr>
                    </template>
                  </tbody>
                  <tfoot>
                    <tr class="finance-total-row">
                      <td colspan="2" class="cell-center">{{ financeState.memberKeyword.trim() ? '筛选合计' : '区间合计' }}（{{ displayedMemberFinanceReport.summary.memberCount }} 人）</td>
                      <td class="cell-num">
                        <div>¥{{ money(displayedMemberFinanceReport.summary.totalRechargePrincipal) }}</div>
                        <small class="finance-subdate">实增 ¥{{ money(displayedMemberFinanceReport.summary.totalActualCredit) }}</small>
                      </td>
                      <td class="cell-num">¥{{ money(displayedMemberFinanceReport.summary.totalConsumption) }}</td>
                      <td class="cell-num">¥{{ financeNumText(displayedMemberFinanceReport.summary.totalTeaCost) }} / ¥{{ financeNumText(displayedMemberFinanceReport.summary.totalBoxCost) }}</td>
                      <td class="cell-num">
                        <div>¥{{ money(displayedMemberFinanceReport.summary.endingBalance) }}</div>
                        <small class="finance-subdate">本 ¥{{ financeNumText(displayedMemberFinanceReport.summary.endingPrincipalBalance) }} · 赠 ¥{{ financeNumText(displayedMemberFinanceReport.summary.endingBonusBalance) }}</small>
                      </td>
                      <td colspan="2"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <EmptyState v-else title="暂无会员财务数据" hint="可调整上方开始/结束日期或点击「全部」查看。" />
            </article>
          </template>

          <!-- ====== 页签 2：出纳日记账（微信小程序） ====== -->
          <template v-else-if="financeState.subTab === 'cashbook'">
            <div v-if="financeState.cashbookReport" class="finance-kpi-grid">
              <article class="panel-card finance-kpi">
                <span>微信小程序实收合计</span>
                <strong>¥{{ money(financeState.cashbookReport.summary.totalIncomeYuan) }}</strong>
                <small>
                  共 {{ financeState.cashbookReport.summary.count }} 笔
                  <template v-if="financeState.cashbookOpeningSource === 'saved'"> · 期初已保存</template>
                  <template v-else-if="financeState.cashbookOpeningSource === 'chained'"> · 期初自动承接上月</template>
                </small>
              </article>
              <article class="panel-card finance-kpi">
                <span>客户扫码总额 / 手续费</span>
                <strong>¥{{ money(financeState.cashbookReport.summary.totalGrossYuan) }}</strong>
                <small>手续费 ¥{{ money(financeState.cashbookReport.summary.totalFeeYuan) }}（默认 {{ financeState.cashbookReport.feeRatePercent }}%，支持导入微信账单校准）</small>
              </article>
              <article class="panel-card finance-kpi">
                <span>退款支出 / 潜在冻结</span>
                <strong>¥{{ money(financeState.cashbookReport.summary.totalExpenseYuan) }}</strong>
                <small v-if="financeState.cashbookReport.summary.unshippedWxCount > 0" class="finance-warn-text">
                  {{ financeState.cashbookReport.summary.unshippedWxCount }} 笔发货未同步（¥{{ money(financeState.cashbookReport.summary.unshippedWxGrossYuan) }}）
                </small>
                <small v-else>期末结余 ¥{{ money(financeState.cashbookReport.summary.closingBalanceYuan) }}</small>
              </article>
              <article class="panel-card finance-kpi">
                <span>茶叶 / 礼盒成本</span>
                <strong>¥{{ money(financeState.cashbookReport.summary.totalTeaCostYuan) }} / ¥{{ money(financeState.cashbookReport.summary.totalBoxCostYuan) }}</strong>
                <small v-if="financeState.cashbookReport.summary.missingCostCount > 0" class="finance-warn-text">{{ financeState.cashbookReport.summary.missingCostCount }} 笔微信买茶单待补成本</small>
                <small v-else>微信直付成本已完整</small>
              </article>
            </div>

            <article class="panel-card finance-table-card">
              <div class="finance-table-note">
                <span>
                  区间：<strong>{{ financeState.cashbookStartDate }} 至 {{ financeState.cashbookEndDate }}</strong> · 仅含微信小程序真实资金流（充值 / 微信直付 / 微信退款），导出 Excel 保留完整 12 列格式。
                </span>
                <span v-if="financeState.cashbookFilter !== 'all' || financeState.cashbookKeyword.trim()" class="finance-subdate">
                  · 当前筛选命中 {{ filteredCashbookRows.length }} / {{ financeState.cashbookReport?.rows?.length || 0 }} 笔
                </span>
                <span v-if="financeState.cashbookReport && financeState.cashbookReport.dataScope && financeState.cashbookReport.dataScope.truncated" class="finance-warn-text">
                  · 数据量已达单次读取上限（{{ financeState.cashbookReport.dataScope.maxRows }} 条，集合：{{ (financeState.cashbookReport.dataScope.truncatedCollections || []).join('、') }}），部分历史流水可能未完整加载。
                </span>
              </div>
              <div v-if="financeState.cashbookReport" class="finance-table-scroll">
                <table class="finance-clean-table finance-cashbook-clean">
                  <thead>
                    <tr>
                      <th class="cell-center">日期</th>
                      <th>摘要 / 客户</th>
                      <th>产品 / 单号</th>
                      <th class="cell-num">实收 / 支出</th>
                      <th class="cell-num">扫码 / 手续费</th>
                      <th class="cell-num">结余</th>
                      <th class="cell-num">茶 / 盒成本</th>
                      <th class="cell-center">状态 / 发票</th>
                      <th class="cell-center" style="width: 72px;">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr class="finance-opening-row">
                      <td class="cell-center">—</td>
                      <td><strong>期初结存</strong></td>
                      <td class="finance-subdate">承接上期结余（可在上方修改保存）</td>
                      <td></td>
                      <td></td>
                      <td class="cell-num cell-strong">¥{{ money(financeState.cashbookReport.openingBalanceYuan) }}</td>
                      <td></td>
                      <td></td>
                      <td></td>
                    </tr>
                    <tr v-for="row in filteredCashbookRows" :key="row.overrideKey" :class="{ 'finance-frozen-row': row.isPotentialFrozen }">
                      <td class="cell-center">
                        <div class="cell-strong">{{ row.date }}</div>
                        <small v-if="row.paidDate && row.paidDate !== row.date" class="finance-subdate">付 {{ row.paidDate.slice(5) }}</small>
                      </td>
                      <td>
                        <div class="finance-primary-cell">
                          <strong>{{ row.summary }}</strong>
                          <span class="finance-biz-chip">{{ row.bizLabel || row.sourceType }}</span>
                        </div>
                        <small class="finance-subdate">
                          {{ row.customerName || '微信客户' }}
                          <template v-if="row.customerPhone"> · {{ row.customerPhone }}</template>
                        </small>
                      </td>
                      <td class="col-product">
                        <div>{{ row.productSummary || '—' }}</div>
                        <small v-if="row.orderNo || row.transactionId" class="finance-subdate mono-id">
                          {{ row.orderNo || '' }}
                          <template v-if="row.transactionId"> · 微信 {{ row.transactionId.slice(-8) }}</template>
                        </small>
                      </td>
                      <td class="cell-num">
                        <div v-if="row.incomeYuan > 0" class="cell-strong finance-income-text">+¥{{ money(row.incomeYuan) }}</div>
                        <div v-if="row.expenseYuan > 0" class="cell-strong finance-expense-text">-¥{{ money(row.expenseYuan) }}</div>
                      </td>
                      <td class="cell-num">
                        <div>{{ row.grossYuan > 0 ? `¥${money(row.grossYuan)}` : '—' }}</div>
                        <small v-if="row.feeYuan !== 0 && row.feeYuan != null" class="finance-subdate">费 ¥{{ money(row.feeYuan) }}</small>
                      </td>
                      <td class="cell-num cell-strong">¥{{ money(row.balanceYuan) }}</td>
                      <td class="cell-num">
                        <template v-if="row.teaCostYuan !== null || row.boxCostYuan !== null">
                          {{ row.teaCostYuan !== null ? `¥${financeNumText(row.teaCostYuan)}` : '—' }} / {{ row.boxCostYuan !== null ? `¥${financeNumText(row.boxCostYuan)}` : '—' }}
                        </template>
                        <span v-else-if="row.costSource === 'missing'" class="finance-warn-text">待补</span>
                        <span v-else class="finance-subdate">—</span>
                      </td>
                      <td class="cell-center">
                        <div>
                          <span v-if="row.sourceType === 'refund'" class="finance-subdate">退款</span>
                          <span v-else-if="row.wxShippingUploaded" class="finance-tag-ok">已同步</span>
                          <span v-else-if="row.isPotentialFrozen" class="finance-tag-warn">未同步</span>
                          <span v-else class="finance-subdate">—</span>
                        </div>
                        <small v-if="row.invoiceStatus" class="finance-subdate">{{ row.invoiceStatus }}</small>
                      </td>
                      <td class="cell-center">
                        <button
                          type="button"
                          class="ghost-button small"
                          @click="openFinanceOverrideModal('cashbook', row, { title: '校准出纳流水', hint: `${row.summary} · 单号 ${row.orderNo || '-'} · 支付日 ${row.paidDate} · 推算到账 ${row.estimatedDate}` })"
                        >校准</button>
                      </td>
                    </tr>
                    <tr v-if="!filteredCashbookRows.length">
                      <td colspan="9" class="cell-center finance-empty-row">当前日期区间暂无微信小程序资金流水，可调整开始/结束日期或切换「按支付日期」查看。</td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr class="finance-total-row">
                      <td colspan="3" class="cell-center">区间合计（{{ financeState.cashbookReport.summary.count }} 笔）</td>
                      <td class="cell-num">
                        <div class="finance-income-text">+¥{{ money(financeState.cashbookReport.summary.totalIncomeYuan) }}</div>
                        <small v-if="financeState.cashbookReport.summary.totalExpenseYuan > 0" class="finance-expense-text">-¥{{ money(financeState.cashbookReport.summary.totalExpenseYuan) }}</small>
                      </td>
                      <td class="cell-num">
                        <div>¥{{ money(financeState.cashbookReport.summary.totalGrossYuan) }}</div>
                        <small class="finance-subdate">费 ¥{{ money(financeState.cashbookReport.summary.totalFeeYuan) }}</small>
                      </td>
                      <td class="cell-num">¥{{ money(financeState.cashbookReport.summary.closingBalanceYuan) }}</td>
                      <td class="cell-num">¥{{ financeNumText(financeState.cashbookReport.summary.totalTeaCostYuan) }} / ¥{{ financeNumText(financeState.cashbookReport.summary.totalBoxCostYuan) }}</td>
                      <td colspan="2"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </article>
          </template>

          <!-- ====== 页签 3：会员钱包全量流水 ====== -->
          <template v-else>
            <div class="finance-kpi-grid">
              <article class="panel-card finance-kpi">
                <span>命中流水笔数</span>
                <strong>{{ numberText(financeState.ledgerSummary.count) }}</strong>
                <small>{{ financeState.ledgerMemberLabel ? `仅看 ${financeState.ledgerMemberLabel}` : '覆盖全部会员钱包流水' }}</small>
              </article>
              <article class="panel-card finance-kpi">
                <span>入账总额（充值/退款/增额）</span>
                <strong>+¥{{ money(financeState.ledgerSummary.totalCreditYuan) }}</strong>
                <small>仅统计已入账（posted）流水</small>
              </article>
              <article class="panel-card finance-kpi">
                <span>支出总额（消费/扣减/充值退款）</span>
                <strong class="finance-expense-text">-¥{{ money(financeState.ledgerSummary.totalDebitYuan) }}</strong>
                <small>含商城、堂饮、预约、活动及柜台手扣</small>
              </article>
              <article class="panel-card finance-kpi">
                <span>区间净变动</span>
                <strong>{{ financeState.ledgerSummary.netYuan >= 0 ? '+' : '-' }}¥{{ money(Math.abs(financeState.ledgerSummary.netYuan)) }}</strong>
                <small>可按单号/会员/日期交叉核对</small>
              </article>
            </div>

            <article class="panel-card finance-table-card">
              <div v-if="financeState.ledgerEntries.length" class="finance-table-scroll">
                <table class="finance-sheet finance-ledger-sheet">
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>会员 / 手机 / 卡号</th>
                      <th>类型</th>
                      <th>变动金额</th>
                      <th>本金变动</th>
                      <th>赠送变动</th>
                      <th>变动后余额</th>
                      <th>关联单号</th>
                      <th class="col-product">说明 / 商品</th>
                      <th>操作人</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="item in financeState.ledgerEntries" :key="item._id">
                      <td class="cell-center">{{ formatDate(item.createdAt) }}</td>
                      <td>
                        <div><strong>{{ item.memberName }}</strong></div>
                        <small class="finance-subdate">{{ [item.memberPhone, item.memberCardNo].filter(Boolean).join(' · ') || '—' }}</small>
                      </td>
                      <td class="cell-center">{{ item.typeLabel }}</td>
                      <td :class="['cell-num cell-strong', item.amountYuan < 0 ? 'finance-expense-text' : '']">
                        {{ item.amountYuan >= 0 ? '+' : '' }}{{ money(item.amountYuan) }}
                      </td>
                      <td class="cell-num">{{ item.principalYuan >= 0 ? '+' : '' }}{{ money(item.principalYuan) }}</td>
                      <td class="cell-num">{{ item.bonusYuan >= 0 ? '+' : '' }}{{ money(item.bonusYuan) }}</td>
                      <td class="cell-num cell-strong">{{ item.balanceAfterYuan == null ? '—' : money(item.balanceAfterYuan) }}</td>
                      <td class="mono-id">{{ item.orderNo || '—' }}</td>
                      <td class="col-product">{{ item.productSummary || item.reason || '—' }}</td>
                      <td class="cell-center">{{ item.adminName || '系统' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <EmptyState v-else title="暂无钱包流水记录" hint="可清空筛选条件或调整日期范围重新查询。" />
              <div v-if="financeState.ledgerPage.total > financeState.ledgerPage.pageSize" class="pager">
                <span>第 {{ financeState.ledgerPage.page }} / {{ financeState.ledgerPage.pageCount }} 页（共 {{ financeState.ledgerPage.total }} 条）</span>
                <button type="button" :disabled="financeState.ledgerPage.page <= 1" @click="changeLedgerPage(-1)">上一页</button>
                <button type="button" :disabled="financeState.ledgerPage.page >= financeState.ledgerPage.pageCount" @click="changeLedgerPage(1)">下一页</button>
              </div>
            </article>
          </template>
        </section>

        <section v-if="state.activeTab === 'analytics'" class="analytics-layout" aria-label="经营数据统计">
          <header class="panel-card analytics-command">
            <div>
              <span class="analytics-eyebrow">经营分析 / BUSINESS REVIEW</span>
              <h2>经营表现</h2>
              <p>{{ analyticsScopeText }}</p>
            </div>
            <div class="analytics-range" role="group" aria-label="统计周期">
              <button
                v-for="option in ANALYTICS_RANGE_OPTIONS"
                :key="option.days"
                type="button"
                :class="{ active: analyticsRangeDays === option.days }"
                :aria-pressed="analyticsRangeDays === option.days"
                :disabled="state.loading === '读取统计'"
                @click="setAnalyticsRange(option.days)"
              >{{ option.label }}</button>
            </div>
          </header>

          <article class="panel-card analytics-revenue">
            <div class="analytics-revenue-head">
              <span>订单净收入</span>
              <em :data-tone="analyticsDeltaTone('revenue')">{{ analyticsDeltaText("revenue") }}</em>
            </div>
            <strong><small>¥</small>{{ analyticsMoney(state.analytics?.summary?.revenue) }}</strong>
            <p>{{ analyticsPeriodText }}</p>
            <div class="analytics-revenue-breakdown">
              <span><small>订单销售额</small><b>¥{{ analyticsMoney(state.analytics?.summary?.grossRevenue) }}</b></span>
              <span><small>已记录退款</small><b>¥{{ analyticsMoney(state.analytics?.summary?.refunds) }}</b></span>
              <span><small>退款率</small><b>{{ numberText(state.analytics?.summary?.refundRate || 0) }}%</b></span>
            </div>
          </article>

          <aside class="analytics-snapshot" aria-label="经营关键指标">
            <article class="panel-card analytics-stat">
              <span>支付订单</span>
              <strong>{{ numberText(state.analytics?.summary?.orders || 0) }}</strong>
              <small :data-tone="analyticsDeltaTone('orders')">{{ analyticsDeltaText("orders") }}</small>
            </article>
            <article class="panel-card analytics-stat">
              <span>平均客单价</span>
              <strong>¥{{ analyticsMoney(state.analytics?.summary?.averageOrder) }}</strong>
              <small :data-tone="analyticsDeltaTone('averageOrder')">{{ analyticsDeltaText("averageOrder") }}</small>
            </article>
            <article class="panel-card analytics-stat">
              <span>新增预约</span>
              <strong>{{ numberText(state.analytics?.summary?.reservations || 0) }}</strong>
              <small :data-tone="analyticsDeltaTone('reservations')">{{ analyticsDeltaText("reservations") }}</small>
            </article>
            <article class="panel-card analytics-stat">
              <span>活动报名</span>
              <strong>{{ numberText(state.analytics?.summary?.signups || 0) }}</strong>
              <small :data-tone="analyticsDeltaTone('signups')">{{ analyticsDeltaText("signups") }}</small>
            </article>
          </aside>

          <article class="panel-card analytics-trend-panel">
            <div class="analytics-panel-head">
              <div><span>收入走势</span><h2>每日订单净收入</h2></div>
              <p>已扣除订单累计退款</p>
            </div>
            <div v-if="analyticsTrendGeometry.points.length" class="analytics-chart-wrap">
              <div class="analytics-y-axis" aria-hidden="true">
                <span>¥{{ analyticsMoney(analyticsTrendGeometry.max) }}</span>
                <span>¥{{ analyticsMoney(analyticsTrendGeometry.half) }}</span>
                <span>0</span>
              </div>
              <svg
                class="analytics-line-chart"
                :viewBox="`0 0 ${analyticsTrendGeometry.width} ${analyticsTrendGeometry.height}`"
                role="img"
                :aria-label="`${analyticsPeriodText} 每日订单净收入趋势`"
                preserveAspectRatio="none"
              >
                <line x1="0" :y1="18" :x2="analyticsTrendGeometry.width" :y2="18" class="chart-grid-line" />
                <line x1="0" :y1="(18 + analyticsTrendGeometry.baseline) / 2" :x2="analyticsTrendGeometry.width" :y2="(18 + analyticsTrendGeometry.baseline) / 2" class="chart-grid-line" />
                <line x1="0" :y1="analyticsTrendGeometry.baseline" :x2="analyticsTrendGeometry.width" :y2="analyticsTrendGeometry.baseline" class="chart-grid-line" />
                <path v-if="analyticsTrendGeometry.area" :d="analyticsTrendGeometry.area" class="chart-area" />
                <polyline v-if="analyticsTrendGeometry.line" :points="analyticsTrendGeometry.line" class="chart-line" />
                <g v-if="analyticsTrendGeometry.points.length <= 31">
                  <circle v-for="point in analyticsTrendGeometry.points" :key="point.date" :cx="point.x" :cy="point.y" r="3" class="chart-point">
                    <title>{{ point.date }}：净收入 ¥{{ analyticsMoney(point.amount) }}，{{ point.orders }} 笔订单</title>
                  </circle>
                </g>
              </svg>
              <div class="analytics-x-axis" aria-hidden="true">
                <span v-for="point in analyticsTrendGeometry.labels" :key="point.date">{{ point.label }}</span>
              </div>
            </div>
            <EmptyState v-else title="暂无收入走势" hint="当前统计周期内还没有可绘制的支付订单。" />
          </article>

          <aside class="panel-card analytics-channel-panel">
            <div class="analytics-panel-head">
              <div><span>收入结构</span><h2>订单渠道构成</h2></div>
            </div>
            <div v-if="analyticsChannels.length" class="analytics-channel-list">
              <div v-for="channel in analyticsChannels" :key="channel.key" class="analytics-channel-item">
                <div><strong>{{ channel.name }}</strong><span>{{ channel.orders }} 笔</span></div>
                <div class="analytics-progress"><i :style="{ width: `${Math.min(100, Number(channel.share || 0))}%` }"></i></div>
                <p><b>¥{{ analyticsMoney(channel.amount) }}</b><span>{{ numberText(channel.share) }}%</span></p>
              </div>
            </div>
            <EmptyState v-else title="暂无渠道数据" hint="有支付订单后会显示零售与堂饮构成。" />
            <p class="analytics-footnote">按订单销售额计算，退款暂不向渠道分摊。</p>
          </aside>

          <article class="panel-card analytics-ranking">
            <div class="analytics-panel-head">
              <div><span>商品表现</span><h2>热销项目贡献榜</h2></div>
              <p>按订单销售额排序</p>
            </div>
            <div v-if="analyticsTopItems.length" class="table-wrap">
              <table>
                <caption>统计周期内热销项目销售贡献</caption>
                <thead><tr><th scope="col">排名</th><th scope="col">项目</th><th scope="col">业务</th><th scope="col">销量</th><th scope="col">销售额</th><th scope="col">贡献率</th></tr></thead>
                <tbody>
                  <tr v-for="item in analyticsTopItems" :key="`${item.type}-${item.name}`">
                    <td><span class="analytics-rank">{{ String(item.rank).padStart(2, "0") }}</span></td>
                    <td><strong>{{ item.name }}</strong></td>
                    <td><span class="status-pill neutral">{{ item.type }}</span></td>
                    <td>{{ numberText(item.count) }}</td>
                    <td><strong>¥{{ analyticsMoney(item.amount) }}</strong></td>
                    <td><div class="analytics-share"><span class="analytics-share-track"><i :style="{ width: `${Math.min(100, Number(item.share || 0))}%` }"></i></span><span>{{ numberText(item.share) }}%</span></div></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <EmptyState v-else title="暂无热销项目" hint="当前周期有已支付订单后会自动生成真实销售排行。" :action-label="emptyActionLabel('analytics')" @action="handleEmptyAction('analytics')" />
          </article>
        </section>

        <section v-if="state.activeTab === 'audit'" class="list-workspace">
          <article class="panel-card data-panel audit-panel">
            <div class="panel-toolbar">
              <input v-model="filters.auditKeyword" class="line-input" aria-label="搜索审计日志" placeholder="动作、管理员、详情" @keydown.enter="resetPageAndLoad('audit', loadAuditLogs)">
              <button class="secondary-action small" type="button" @click="resetPageAndLoad('audit', loadAuditLogs)">筛选</button>
              <button v-if="hasPermission('export.read')" class="secondary-action small" type="button" @click="exportAuditLogs">{{ exportScopeLabel }}</button>
            </div>
            <div class="table-wrap">
              <table>
                <caption>后台关键操作审计日志</caption>
                <thead><tr><th scope="col">时间</th><th scope="col">动作</th><th scope="col">管理员</th><th scope="col">摘要</th></tr></thead>
                <tbody>
                  <tr
                    v-for="log in state.auditLogs"
                    :key="log._id"
                    :class="['interactive-row', { selected: state.selectedAuditLogId === log._id }]"
                    role="button"
                    tabindex="0"
                    :aria-selected="state.selectedAuditLogId === log._id"
                    :aria-label="`查看审计日志：${log.action || '后台操作'}`"
                    @click="selectAuditLog(log)"
                    @keydown.enter.prevent="selectAuditLog(log)"
                    @keydown.space.prevent="selectAuditLog(log)"
                  >
                    <td>{{ formatDate(log.createdAt) }}</td>
                    <td>{{ log.action }}</td>
                    <td>{{ log.adminUid || log.adminOpenid || "-" }}</td>
                    <td><small>{{ auditSummary(log) }}</small></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <EmptyState v-if="state.auditLogs.length === 0" :title="emptyTitle('audit')" :hint="emptyHint('audit')" :action-label="emptyActionLabel('audit')" @action="handleEmptyAction('audit')" />
            <div v-if="pageMetaFor('audit').total > pageMetaFor('audit').pageSize" class="pager">
              <span>{{ pageRangeText('audit') }}</span>
              <button type="button" :disabled="pageMetaFor('audit').page <= 1" @click="changePage('audit', -1, loadAuditLogs)">上一页</button>
              <button type="button" :disabled="pageMetaFor('audit').page >= pageMetaFor('audit').pageCount" @click="changePage('audit', 1, loadAuditLogs)">下一页</button>
            </div>
          </article>
          <div v-if="state.drawers.audit && selectedAuditLog" class="editor-drawer" role="dialog" aria-modal="true" aria-label="审计详情">
            <div class="editor-drawer-mask" @click="closeDrawer('audit')"></div>
            <aside class="panel-card detail-panel drawer-panel">
            <div class="panel-title"><h2>审计详情</h2><span class="status-pill neutral">{{ selectedAuditLog.action }}</span><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('audit')">×</button></div>
            <DetailRow label="时间" :value="formatDate(selectedAuditLog.createdAt)" />
            <DetailRow label="管理员" :value="selectedAuditLog.adminUid || selectedAuditLog.adminOpenid || '-'" />
            <DetailRow label="摘要" :value="auditSummary(selectedAuditLog)" />
            <div class="change-list" v-if="auditChangeEntries(selectedAuditLog).length">
              <h3>字段变更</h3>
              <div v-for="change in auditChangeEntries(selectedAuditLog)" :key="change.field" class="change-row">
                <strong>{{ change.field }}</strong>
                <span>{{ change.before }}</span>
                <em>→</em>
                <span>{{ change.after }}</span>
              </div>
            </div>
            <div class="raw-detail">
              <h3>原始详情</h3>
              <code>{{ JSON.stringify(selectedAuditLog.detail || {}, null, 2) }}</code>
            </div>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'notifications'" class="list-workspace">
          <article class="panel-card data-panel">
            <div class="panel-toolbar">
              <input v-model="filters.notificationKeyword" class="line-input" aria-label="搜索通知日志" placeholder="类型、OpenID、模板、原因" @keydown.enter="resetPageAndLoad('notifications', loadNotificationLogs)">
              <button class="secondary-action small" type="button" @click="resetPageAndLoad('notifications', loadNotificationLogs)">筛选</button>
              <button v-if="hasPermission('export.read')" class="secondary-action small" type="button" @click="exportNotificationLogs">{{ exportScopeLabel }}</button>
              <button v-if="hasPermission('notification.write')" class="primary-action small" type="button" @click="openDrawer('notification')">测试通知</button>
            </div>
            <div class="table-wrap">
              <table>
                <caption>订阅消息投递日志</caption>
                <thead><tr><th scope="col">时间</th><th scope="col">类型</th><th scope="col">状态</th><th scope="col">模板/OpenID</th><th scope="col">原因</th></tr></thead>
                <tbody>
                  <tr v-for="log in state.notificationLogs" :key="log._id">
                    <td>{{ formatDate(log.createdAt) }}</td>
                    <td>{{ log.kind || "-" }}</td>
                    <td><span :class="['status-pill', statusTone(log.status)]">{{ log.status || "-" }}</span></td>
                    <td><strong>{{ log.templateId || "-" }}</strong><small>{{ maskOpenid(log.openid) }}</small></td>
                    <td><small>{{ log.reason || log.error || "-" }}</small></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <EmptyState v-if="state.notificationLogs.length === 0" :title="emptyTitle('notifications')" :hint="emptyHint('notifications')" :action-label="emptyActionLabel('notifications')" @action="handleEmptyAction('notifications')" />
            <div v-if="pageMetaFor('notifications').total > pageMetaFor('notifications').pageSize" class="pager">
              <span>{{ pageRangeText('notifications') }}</span>
              <button type="button" :disabled="pageMetaFor('notifications').page <= 1" @click="changePage('notifications', -1, loadNotificationLogs)">上一页</button>
              <button type="button" :disabled="pageMetaFor('notifications').page >= pageMetaFor('notifications').pageCount" @click="changePage('notifications', 1, loadNotificationLogs)">下一页</button>
            </div>
          </article>
          <div v-if="state.drawers.notification && hasPermission('notification.write')" class="editor-drawer" role="dialog" aria-modal="true" aria-label="测试通知">
            <div class="editor-drawer-mask" @click="closeDrawer('notification')"></div>
            <aside class="panel-card editor-panel drawer-panel">
            <div class="panel-title"><h2>测试通知</h2><button class="ghost-button icon-action" type="button" aria-label="关闭" @click="closeDrawer('notification')">×</button></div>
            <form class="editor-grid" @submit.prevent="sendTestNotice">
              <label><span>类型</span><select v-model="noticeTestForm.kind"><option value="reservationStatus">预约状态</option><option value="eventStatus">活动报名</option><option value="orderShipped">订单发货</option><option value="orderPaid">订单支付</option></select></label>
              <label><span>OpenID</span><input v-model="noticeTestForm.openid" placeholder="用户 OpenID"></label>
              <label class="wide"><span>备注</span><textarea v-model="noticeTestForm.note" rows="3"></textarea></label>
              <div class="drawer-actions wide">
                <button type="button" class="secondary-action" @click="closeDrawer('notification')">取消</button>
                <button class="primary-action" type="submit">发送测试</button>
              </div>
            </form>
            </aside>
          </div>
        </section>

        <section v-if="state.activeTab === 'system'" class="system-grid">
          <article class="panel-card metric-card large">
            <span>正常</span>
            <strong>{{ state.systemStatus?.summary?.ok || 0 }}</strong>
            <p>已通过检查</p>
          </article>
          <article class="panel-card metric-card large">
            <span>提醒</span>
            <strong>{{ state.systemStatus?.summary?.warn || 0 }}</strong>
            <p>需要补配置</p>
          </article>
          <article class="panel-card metric-card large">
            <span>错误</span>
            <strong>{{ state.systemStatus?.summary?.error || 0 }}</strong>
            <p>会影响生产</p>
          </article>
          <article class="panel-card wide-table">
            <div class="panel-title"><h2>系统检查</h2><button class="secondary-action small" type="button" @click="loadSystemStatus">重新检查</button></div>
            <div class="status-grid">
              <div v-for="item in (state.systemStatus?.checks || [])" :key="item.key" :class="['status-check', item.status]">
                <span><CheckCircle2 :size="17" :stroke-width="1.8" /></span>
                <strong>{{ item.label }}</strong>
                <small>{{ item.detail }}</small>
              </div>
            </div>
            <EmptyState v-if="(state.systemStatus?.checks || []).length === 0" title="暂无系统检查结果" hint="重新检查后会读取当前云端配置和包体规则。" :action-label="emptyActionLabel('system')" @action="handleEmptyAction('system')" />
          </article>
          <article v-if="(state.systemStatus?.functionHealth?.results || []).length" class="panel-card wide-table">
            <div class="panel-title">
              <h2>云函数探测明细</h2>
              <span>{{ state.systemStatus.functionHealth.passed.length }}/{{ state.systemStatus.functionHealth.total }} 可调用</span>
            </div>
            <div class="table-wrap">
              <table class="health-table">
                <caption>云函数健康探测明细</caption>
                <thead>
                  <tr><th>函数</th><th>状态</th><th>耗时</th><th>结果</th></tr>
                </thead>
                <tbody>
                  <tr v-for="item in state.systemStatus.functionHealth.results" :key="item.name">
                    <td><strong class="health-function-name">{{ item.name }}</strong></td>
                    <td><span :class="['status-pill', item.ok ? 'good' : 'danger']">{{ item.ok ? "可调用" : "异常" }}</span></td>
                    <td>{{ item.durationMs ? item.durationMs + "ms" : "-" }}</td>
                    <td>{{ item.message || "-" }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>
        </section>

        <section v-if="state.activeTab === 'settings'" class="panel-card settings-panel">
          <form class="settings-stack" @submit.prevent="saveSettings">
            <div class="settings-section">
              <div class="settings-section-head">
                <span>01</span>
                <h2>门店与品牌</h2>
              </div>
              <div class="settings-fields">
                <label><span>品牌名</span><input v-model="state.settings.brandName"></label>
                <label><span>门店名</span><input v-model="state.settings.storeName"></label>
                <label class="wide"><span>品牌标语</span><input v-model="state.settings.slogan"></label>
                <label><span>电话</span><input v-model="state.settings.phone"></label>
                <label><span>营业时间</span><input v-model="state.settings.businessHours"></label>
                <label class="wide"><span>地址</span><input v-model="state.settings.address"></label>
                <label class="wide"><span>预约规则文案</span><textarea v-model="state.settings.reservationRule" rows="4" placeholder="展示给顾客的说明（非系统强制逻辑）"></textarea></label>
                <label><span>取消提前小时</span><input v-model.number="state.settings.reservationCancelAdvanceHours" type="number" min="1" max="168" step="1" title="已支付预约须至少提前这么多小时取消才可自助全额退"></label>
                <label><span>待支付锁单分钟</span><input v-model.number="state.settings.reservationLockMinutes" type="number" min="1" max="120" step="1" title="提交预约后须在多少分钟内完成微信支付"></label>
                <label><span>自动完成宽限分钟</span><input v-model.number="state.settings.reservationAutoCompleteGraceMinutes" type="number" min="0" max="1440" step="1" title="已确认预约在结束时间后再等这么多分钟，自动标为已完成"></label>
              </div>
            </div>

            <div class="settings-section">
              <div class="settings-section-head">
                <span>02</span>
                <h2>预约计价</h2>
              </div>
              <div class="settings-fields">
                <p class="settings-note settings-intro">
                  真正扣款规则：按开始时刻落入日间/晚间价带，满「最短时长」收基础价，超出部分按步长加价。与「茶室信息」无关。
                </p>
                <label><span>可约开始</span><input v-model="state.settings.bookingOpenTime" placeholder="10:00"></label>
                <label><span>可约结束</span><input v-model="state.settings.bookingCloseTime" placeholder="21:30"></label>
                <label><span>最短时长（分钟）</span><input v-model.number="state.settings.bookingMinDurationMinutes" type="number" min="30" max="480" step="15"></label>
                <label><span>时段步长（分钟）</span><input v-model.number="state.settings.bookingSlotStepMinutes" type="number" min="15" max="60" step="15"></label>
                <label><span>每场人数上限</span><input v-model.number="state.settings.bookingMaxPeople" type="number" min="1" max="30"></label>
                <label><span>加时单价（每步长）</span><input v-model.number="state.settings.bookingHalfHourPrice" type="number" min="0" step="1"></label>
                <label><span>日间名称</span><input v-model="state.settings.bookingDayLabel" placeholder="日间"></label>
                <label><span>日间起点</span><input v-model="state.settings.bookingDayStart" placeholder="10:00"></label>
                <label><span>日间终点</span><input v-model="state.settings.bookingDayEnd" placeholder="19:30"></label>
                <label><span>日间满时长价</span><input v-model.number="state.settings.bookingDayBasePrice" type="number" min="0" step="1"></label>
                <label><span>晚间名称</span><input v-model="state.settings.bookingEveningLabel" placeholder="晚间"></label>
                <label><span>晚间起点</span><input v-model="state.settings.bookingEveningStart" placeholder="19:30"></label>
                <label><span>晚间终点</span><input v-model="state.settings.bookingEveningEnd" placeholder="21:30"></label>
                <label><span>晚间满时长价</span><input v-model.number="state.settings.bookingEveningBasePrice" type="number" min="0" step="1"></label>
                <label><span>赠茶泡数</span><input v-model.number="state.settings.bookingGiftTeaCups" type="number" min="0" max="20"></label>
                <label><span>赠茶价值（元）</span><input v-model.number="state.settings.bookingGiftTeaValueYuan" type="number" min="0" step="1"></label>
                <label class="wide"><span>赠茶文案</span><input v-model="state.settings.bookingGiftTeaCopy" placeholder="含赠 2 泡茶（价值 ¥78）"></label>
              </div>
              <p class="settings-note">茶室预付：用户自助取消须提前「取消提前小时」才全额退；后台取消可选手动全额/部分/不退。锁单超时后待支付单自动释放时段。已确认预约过「结束时间 + 自动完成宽限」后由定时任务标为已完成（默认 60 分钟，未到店仍需人工标记）。</p>
            </div>
            <div class="settings-section" v-if="hasPermission('catalog.read')">
              <div class="settings-section-head">
                <span>03</span>
                <h2>茶室信息</h2>
              </div>
              <div class="settings-fields">
                <p class="settings-note settings-intro">
                  门店只有一间可预约茶室，这里维护前台「预约茶室」页展示的名称、图片与可约状态；计价在上方「预约计价」配置。保存后小程序与排期看板立即生效。
                </p>
                <label><span>茶室名称</span><input v-model="state.roomForm.name" placeholder="如 观山雅间"></label>
                <label><span>容量</span><input v-model="state.roomForm.capacity" placeholder="如 2-4人"></label>
                <label><span>楼层/氛围</span><input v-model="state.roomForm.floor" placeholder="如 安静雅致 ｜ 观山景"></label>
                <label class="file-picker wide">
                  <span>茶室图片</span>
                  <Upload :size="17" :stroke-width="1.8" />
                  <input accept="image/*" type="file" @change="uploadFormImage('room', $event)">
                  <em>{{ uploadState.room || "选择本地图片上传到云存储" }}</em>
                </label>
                <label v-if="displayImage(state.roomForm.image)" class="wide">
                  <span>当前图片</span>
                  <img :src="displayImage(state.roomForm.image)" alt="茶室图片" style="max-width: 180px; border-radius: 8px; border: 1px solid var(--admin-line);">
                </label>
              </div>
              <div class="settings-switches">
                <label class="switch"><input v-model="state.roomForm.visible" type="checkbox"> 开放预约（关闭后小程序不可约）</label>
              </div>
              <div class="settings-row-actions">
                <button v-if="hasPermission('catalog.write')" class="secondary-action" type="button" @click="saveRoomInfo">保存茶室信息</button>
                <span v-else class="permission-note">当前角色无修改茶室信息的权限。</span>
              </div>
            </div>
            <div class="settings-section">
              <div class="settings-section-head">
                <span>04</span>
                <h2>会员与积分</h2>
              </div>
              <div class="settings-fields">
                <label><span>积分倍率</span><input v-model.number="state.settings.memberPointRate" type="number" min="0"></label>
                <label><span>一档会员</span><input v-model="state.settings.levelOneName"></label>
                <label><span>一档门槛</span><input v-model.number="state.settings.levelOneMinSpend" type="number" min="0"></label>
                <label><span>一档折扣</span><input v-model.number="state.settings.levelOneDiscountRate" type="number" min="0.01" max="1" step="0.01"></label>
                <label><span>二档会员</span><input v-model="state.settings.levelTwoName"></label>
                <label><span>二档门槛</span><input v-model.number="state.settings.levelTwoMinSpend" type="number" min="0"></label>
                <label><span>二档折扣</span><input v-model.number="state.settings.levelTwoDiscountRate" type="number" min="0.01" max="1" step="0.01"></label>
                <label><span>三档会员</span><input v-model="state.settings.levelThreeName"></label>
                <label><span>三档门槛</span><input v-model.number="state.settings.levelThreeMinSpend" type="number" min="0"></label>
                <label><span>三档折扣</span><input v-model.number="state.settings.levelThreeDiscountRate" type="number" min="0.01" max="1" step="0.01"></label>
                <label><span>微信支付手续费率（%）</span><input v-model.number="state.settings.wechatFeeRatePercent" type="number" min="0" max="10" step="0.01" placeholder="默认 0.54"></label>
              </div>
              <div class="settings-subsection">
                <h3>会员储值档位</h3>
                <p class="settings-note">顾客在小程序会员页看到的充值档位；金额以「充值 / 赠送」填写，保存后前台会员页自动同步。停用的档位不再展示，历史充值记录不受影响。</p>
                <div v-if="state.rechargePlans.length" class="recharge-plan-list">
                  <div v-for="plan in state.rechargePlans" :key="plan.id" class="recharge-plan-row" :class="{ 'plan-disabled': plan.enabled === false }">
                    <div class="recharge-plan-main">
                      <strong>{{ plan.title || plan.id }}</strong>
                      <span class="recharge-plan-desc">{{ plan.description || "" }}</span>
                    </div>
                    <div class="recharge-plan-meta">
                      <span>充 ¥{{ plan.principalYuan }} · 送 ¥{{ plan.bonusYuan }} · 到账 ¥{{ plan.totalYuan }}</span>
                      <span :class="['status-pill', plan.enabled === false ? 'warn' : 'good']">{{ plan.enabled === false ? "已停用" : "启用中" }}</span>
                    </div>
                    <div v-if="hasPermission('settings.write')" class="settings-row-actions">
                      <button class="ghost-button small" type="button" @click="editRechargePlan(plan)">编辑</button>
                      <button v-if="plan.enabled !== false" class="ghost-button small danger" type="button" @click="removeRechargePlan(plan)">停用</button>
                    </div>
                  </div>
                </div>
                <p v-else class="settings-note">暂无充值档位。</p>
                <form v-if="state.rechargePlanEditing" class="settings-fields recharge-plan-form" @submit.prevent="saveRechargePlan">
                  <label><span>充值金额（元）</span><input v-model.number="state.rechargePlanForm.principalYuan" type="number" min="1" step="0.01" required></label>
                  <label><span>赠送金额（元）</span><input v-model.number="state.rechargePlanForm.bonusYuan" type="number" min="0" step="0.01" required></label>
                  <label><span>档位名称</span><input v-model="state.rechargePlanForm.title" placeholder="充 500 送 100" required></label>
                  <label class="wide"><span>说明文案</span><input v-model="state.rechargePlanForm.description" placeholder="充值 500 元，赠送 100 元，到账 600 元"></label>
                  <label><span>排序号</span><input v-model.number="state.rechargePlanForm.sortOrder" type="number" min="0"></label>
                  <label class="switch"><input v-model="state.rechargePlanForm.enabled" type="checkbox"> 启用该档位</label>
                  <div class="settings-row-actions">
                    <button class="primary-action small" type="submit" :disabled="state.rechargePlanSaving">{{ state.rechargePlanSaving ? "保存中…" : "保存档位" }}</button>
                    <button class="ghost-button small" type="button" @click="state.rechargePlanEditing = false">取消</button>
                  </div>
                </form>
                <div v-else-if="hasPermission('settings.write')" class="settings-row-actions">
                  <button class="secondary-action" type="button" @click="openRechargePlanForm">新增档位</button>
                </div>
              </div>
            </div>
            <div class="settings-section">
              <div class="settings-section-head">
                <span>05</span>
                <h2>订单与履约</h2>
              </div>
              <div class="settings-switches">
                <label class="switch"><input v-model="state.settings.paymentEnabled" type="checkbox"> 启用微信支付</label>
                <label class="switch"><input v-model="state.settings.pickupEnabled" type="checkbox"> 启用自提</label>
                <label class="switch"><input v-model="state.settings.shippingEnabled" type="checkbox"> 启用配送</label>
              </div>
              <div class="settings-subsection">
                <h3>微信发货信息管理</h3>
                <p class="settings-note">后台标记快递发货、自提/堂饮/预约/充值支付成功时，云函数会自动上传发货信息到微信；用户收到「订单发货通知」后点击进入下方跳转页，即可查询物流、申请售后。</p>
                <div v-if="state.wxShippingStatus" class="settings-status-row">
                  <span class="status-pill" :class="state.wxShippingStatus.isTradeManaged ? 'good' : 'warn'">
                    发货信息管理：{{ state.wxShippingStatus.isTradeManaged ? "已开通" : "未开通" }}
                  </span>
                  <span class="status-pill" :class="state.wxShippingStatus.confirmationCompleted ? 'good' : 'warn'">
                    交易结算确认：{{ state.wxShippingStatus.confirmationCompleted ? "已完成" : "未完成" }}
                  </span>
                  <span class="status-pill" :class="state.wxShippingStatus.jumpPathSynced ? 'good' : 'warn'">
                    通知跳转：{{ state.wxShippingStatus.jumpPathSynced ? "已同步" : "未同步" }}
                  </span>
                </div>
                <p v-if="state.wxShippingStatus && state.wxShippingStatus.managedError" class="settings-status-error">
                  {{ state.wxShippingStatus.managedError }}
                </p>
                <p v-if="state.wxShippingStatus && state.wxShippingStatus.confirmError" class="settings-status-error">
                  {{ state.wxShippingStatus.confirmError }}
                </p>
                <p v-if="state.wxShippingStatus && state.wxShippingStatus.jumpPathError" class="settings-status-error">
                  跳转同步失败：{{ state.wxShippingStatus.jumpPathError }}{{ state.wxShippingStatus.pendingPath ? "（期望路径 " + state.wxShippingStatus.pendingPath + "，微信侧仍生效旧路径）" : "" }}
                </p>
                <div class="settings-fields">
                  <label class="wide"><span>发货通知跳转页</span><input v-model="state.settings.wxShippingJumpPath" placeholder="pages/order-detail/index"></label>
                </div>
                <div class="settings-row-actions">
                  <button v-if="hasPermission('settings.write')" class="secondary-action" type="button" @click="syncWxShippingJumpPath">同步跳转路径到微信</button>
                  <button class="secondary-action" type="button" @click="refreshWxShippingStatus">刷新接入状态</button>
                </div>
              </div>
              <div class="settings-subsection">
                <h3>朋友分享码</h3>
                <p class="settings-note">扫码直接进入小程序首页，茶叶购买 / 茶室预约 / 沙龙活动 / 堂饮茶单均正常可用（堂饮仅限到店扫桌码）。生成后图片可右键另存，发群或打印。</p>
                <div class="table-qr-grid">
                  <div class="table-qr-item">
                    <div class="table-qr-head">
                      <span class="table-qr-no">首页分享码</span>
                      <div class="table-qr-actions">
                        <button v-if="state.shareQr && state.shareQr.fileID" class="mini-action" type="button" @click="downloadShareQr">下载</button>
                      </div>
                    </div>
                    <img v-if="state.shareQr && state.shareQr.url" class="table-qr-img" :src="state.shareQr.url" alt="朋友分享小程序码" />
                    <div v-else class="table-qr-empty">未生成</div>
                  </div>
                </div>
                <div class="settings-row-actions">
                  <button v-if="hasPermission('settings.write')" class="secondary-action" type="button" @click="loadShareQr(true)">{{ state.shareQr ? "重新生成" : "生成分享码" }}</button>
                  <button class="secondary-action" type="button" @click="loadShareQr(false)">刷新</button>
                </div>
              </div>
              <div class="settings-subsection">
                <h3>桌面扫码点单码</h3>
                <p class="settings-note">顾客扫桌上小程序码直接进入点单页并自动绑定桌号。需小程序已发布上线后才能生成，生成后图片可右键另存打印。</p>
                <div class="table-qr-grid">
                  <div v-for="qr in tableQrList" :key="qr.tableNo" class="table-qr-item">
                    <div class="table-qr-head">
                      <span class="table-qr-no">{{ qr.tableNo }} 号桌</span>
                      <div class="table-qr-actions">
                        <button v-if="qr.url" class="mini-action" type="button" @click="downloadTableQr(qr)">下载</button>
                        <button v-if="hasPermission('settings.write')" class="mini-action" type="button" @click="regenerateTableQr(qr.tableNo)">重新生成</button>
                      </div>
                    </div>
                    <img v-if="qr.previewUrl" class="table-qr-img" :src="qr.previewUrl" :alt="qr.tableNo + ' 号桌码'" />
                    <div v-else-if="qr.url" class="table-qr-preview">
                      <img :src="qr.url" :alt="qr.tableNo + ' 号桌小程序码'" />
                      <strong>{{ qr.tableNo }} 号桌</strong>
                    </div>
                    <div v-else class="table-qr-empty">未生成</div>
                  </div>
                </div>
                <div class="settings-row-actions">
                  <button v-if="hasPermission('settings.write')" class="secondary-action" type="button" @click="generateTableQrs">生成 01–04 桌码</button>
                  <button class="secondary-action" type="button" @click="loadTableQrs">刷新</button>
                </div>
              </div>
            </div>
            <div class="settings-section">
              <div class="settings-section-head">
                <span>06</span>
                <h2>订阅消息</h2>
              </div>
              <div class="settings-switches">
                <label class="switch"><input v-model="state.settings.orderNoticeEnabled" type="checkbox"> 订单通知</label>
                <label class="switch"><input v-model="state.settings.staffOrderNoticeEnabled" type="checkbox"> 店员新订单微信提醒</label>
                <label class="switch"><input v-model="state.settings.reservationNoticeEnabled" type="checkbox"> 预约通知</label>
                <label class="switch"><input v-model="state.settings.eventNoticeEnabled" type="checkbox"> 活动通知</label>
              </div>
              <div class="settings-fields">
                <label class="wide"><span>支付成功模板 ID</span><input v-model="state.settings.orderPaidTemplateId"></label>
                <label class="wide"><span>支付成功跳转页</span><input v-model="state.settings.orderPaidPage"></label>
                <label class="wide"><span>发货通知模板 ID</span><input v-model="state.settings.orderShippedTemplateId"></label>
                <label class="wide"><span>发货通知跳转页</span><input v-model="state.settings.orderShippedPage"></label>
                <label class="wide"><span>店员新订单模板 ID</span><input v-model="state.settings.staffOrderTemplateId" placeholder="微信公众平台订阅消息模板 ID"></label>
                <label class="wide"><span>店员新订单字段映射 JSON</span><input v-model="state.settings.staffOrderTemplateMap" placeholder='{"thing1":"orderNo","amount2":"total","phrase3":"status","time4":"time"}'></label>
                <label class="wide"><span>店员新订单跳转页</span><input v-model="state.settings.staffOrderPage" placeholder="pages/profile/index"></label>
                <label class="wide"><span>预约通知模板 ID</span><input v-model="state.settings.reservationTemplateId"></label>
                <label class="wide"><span>预约通知跳转页</span><input v-model="state.settings.reservationNoticePage"></label>
                <label class="wide"><span>活动通知模板 ID</span><input v-model="state.settings.eventTemplateId"></label>
                <label class="wide"><span>活动通知跳转页</span><input v-model="state.settings.eventNoticePage"></label>
              </div>
              <p class="settings-note">店员微信提醒：需配置云函数环境变量 STAFF_OPENIDS 或 ADMIN_OPENIDS（店员 openid，逗号分隔）；店员在小程序「我的」点「接单提醒」授权后，顾客现场点单会推送订阅消息。</p>
            </div>
            <div class="settings-footer">
              <button v-if="hasPermission('settings.write')" class="primary-action" type="submit">保存设置</button>
              <div v-else class="permission-note">当前角色仅可查看设置。</div>
            </div>
          </form>
        </section>
      </section>

      <div v-if="billReconcileModal.open" class="action-dialog-backdrop" @click.self="closeBillReconcileModal">
        <div class="action-dialog bill-reconcile-dialog" role="dialog" aria-modal="true" aria-label="导入微信账单对账">
          <span class="dialog-kicker">WECHAT BILL RECONCILE</span>
          <h2>导入微信商户平台账单自动对账</h2>
          <p>上传从微信商户平台导出的「交易账单」或「资金账单」CSV（当前比对月份：{{ financeState.cashbookMonth }}，建议对交易账单时切换为「按支付日期」，对资金账单时切换为「按预计到账日」）。</p>
          <label class="file-picker wide">
            <span>选择微信账单 CSV 文件</span>
            <Upload :size="17" :stroke-width="1.8" />
            <input accept=".csv,text/csv" type="file" @change="handleBillCsvFile">
            <em>{{ billReconcileModal.fileName || "支持标准微信商户平台 CSV（自动去除反引号与汇总尾行）" }}</em>
          </label>
          <p v-if="billReconcileModal.error" class="finance-warn-text">{{ billReconcileModal.error }}</p>
          <template v-if="billReconcileModal.result">
            <div class="bill-reconcile-kpis">
              <span><small>账单类型</small><strong>{{ billReconcileModal.result.billTypeLabel }}</strong></span>
              <span><small>完全一致</small><strong>{{ billReconcileModal.result.matchedExact.length }} 笔</strong></span>
              <span><small>待校准（费率/到账日）</small><strong class="finance-warn-text">{{ billReconcileModal.result.matchedDiff.length }} 笔</strong></span>
              <span><small>系统有 · 微信无</small><strong>{{ billReconcileModal.result.systemOnly.length }} 笔</strong></span>
              <span><small>微信有 · 系统无</small><strong class="finance-warn-text">{{ billReconcileModal.result.wechatOnly.length }} 笔</strong></span>
            </div>

            <div v-if="billReconcileModal.result.matchedDiff.length" class="bill-reconcile-section">
              <h3>待校准差异项（点击下方按钮可一键回填真实手续费与到账日）</h3>
              <div class="bill-reconcile-table-wrap">
                <table class="finance-sheet">
                  <thead>
                    <tr>
                      <th>单号</th>
                      <th>摘要</th>
                      <th>系统日期 → 账单日期</th>
                      <th>系统手续费 → 账单手续费</th>
                      <th>系统净额 → 账单净额</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="d in billReconcileModal.result.matchedDiff" :key="d.overrideKey">
                      <td class="mono-id">{{ d.orderNo || d.transactionId }}</td>
                      <td>{{ d.summary }}</td>
                      <td class="cell-center">{{ d.sysDate }} → {{ d.billDate || d.sysDate }}</td>
                      <td class="cell-num">{{ money(d.sysFee) }} → <strong>{{ money(d.billFee) }}</strong></td>
                      <td class="cell-num">{{ money(d.sysNet) }} → <strong>{{ money(d.billNet) }}</strong></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div v-if="billReconcileModal.result.wechatOnly.length" class="bill-reconcile-section">
              <h3>微信账单有、系统当月未匹配（{{ billReconcileModal.result.wechatOnly.length }} 笔）</h3>
              <div class="bill-reconcile-table-wrap">
                <table class="finance-sheet">
                  <thead>
                    <tr><th>日期</th><th>商户单号</th><th>微信单号</th><th>状态</th><th>金额</th><th>手续费</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="w in billReconcileModal.result.wechatOnly.slice(0, 30)" :key="`${w.rowNo}-${w.transactionId}`">
                      <td class="cell-center">{{ w.date }}</td>
                      <td class="mono-id">{{ w.orderNo || '—' }}</td>
                      <td class="mono-id">{{ w.transactionId || '—' }}</td>
                      <td>{{ w.statusText }}</td>
                      <td class="cell-num">{{ money(w.isRefund ? w.refundYuan : w.grossYuan) }}</td>
                      <td class="cell-num">{{ money(w.feeYuan) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div v-if="billReconcileModal.result.systemOnly.length" class="bill-reconcile-section">
              <h3>系统有、本次账单未出现（{{ billReconcileModal.result.systemOnly.length }} 笔，可能跨月结算或未同步发货）</h3>
              <div class="bill-reconcile-table-wrap">
                <table class="finance-sheet">
                  <thead>
                    <tr><th>日期</th><th>摘要</th><th>商户单号</th><th>客户</th><th>扫码额</th><th>发货同步</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="s in billReconcileModal.result.systemOnly.slice(0, 30)" :key="s.overrideKey">
                      <td class="cell-center">{{ s.date }}</td>
                      <td>{{ s.summary }}</td>
                      <td class="mono-id">{{ s.orderNo || '—' }}</td>
                      <td>{{ s.customerName || '—' }}</td>
                      <td class="cell-num">{{ money(s.grossYuan || s.refundGrossYuan) }}</td>
                      <td class="cell-center">{{ s.wxShippingUploaded ? '已同步' : '未同步' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </template>
          <div class="dialog-actions">
            <button class="secondary-action" type="button" @click="closeBillReconcileModal">关闭</button>
            <button
              v-if="billReconcileModal.result && billReconcileModal.result.patches.length"
              class="primary-action"
              type="button"
              :disabled="billReconcileModal.applying"
              @click="applyBillReconcilePatches"
            >{{ billReconcileModal.applying ? '批量回填中…' : `一键回填 ${billReconcileModal.result.patches.length} 笔真实手续费/到账日` }}</button>
          </div>
        </div>
      </div>

      <div v-if="financeOverrideModal.open" class="action-dialog-backdrop" @click.self="closeFinanceOverrideModal">
        <form class="action-dialog" role="dialog" aria-modal="true" :aria-label="financeOverrideModal.title" @submit.prevent="saveFinanceOverrideForm" @keydown.esc.prevent="closeFinanceOverrideModal">
          <span class="dialog-kicker">FINANCE OVERRIDE</span>
          <h2>{{ financeOverrideModal.title }}</h2>
          <p v-if="financeOverrideModal.hint">{{ financeOverrideModal.hint }}</p>
          <template v-if="financeOverrideModal.kind === 'member_recharge'">
            <label class="wide">
              <span>实际到账月份（YYYY-MM）</span>
              <input v-model="financeOverrideModal.settlementMonth" type="month">
            </label>
            <label class="wide">
              <span>实际到账日期（选填，同步影响出纳日记账）</span>
              <input v-model="financeOverrideModal.settlementDate" type="date">
            </label>
          </template>
          <template v-else-if="financeOverrideModal.kind === 'member_consumption'">
            <label class="wide">
              <span>消费产品说明</span>
              <input v-model="financeOverrideModal.productSummary" placeholder="如：白茶2罐、单丛礼盒2盒">
            </label>
            <div class="dialog-cost-row">
              <label>
                <span>茶叶成本（元）</span>
                <input v-model="financeOverrideModal.teaCostYuan" type="number" min="0" step="0.01" placeholder="留空则按商品库">
              </label>
              <label>
                <span>礼盒成本（元）</span>
                <input v-model="financeOverrideModal.boxCostYuan" type="number" min="0" step="0.01" placeholder="0">
              </label>
            </div>
          </template>
          <template v-else>
            <div class="dialog-cost-row">
              <label>
                <span>实际到账日期</span>
                <input v-model="financeOverrideModal.settlementDate" type="date">
              </label>
              <label>
                <span>摘要</span>
                <input v-model="financeOverrideModal.summary" placeholder="会员充值到账 / 销售茶叶">
              </label>
            </div>
            <div class="dialog-cost-row">
              <label v-if="financeOverrideModal.sourceType === 'refund'">
                <span>实际退款支出（元）</span>
                <input v-model="financeOverrideModal.expenseYuan" type="number" min="0" step="0.01" :placeholder="financeOverrideModal.autoExpenseHint">
              </label>
              <label v-else>
                <span>实际收入（元）</span>
                <input v-model="financeOverrideModal.incomeYuan" type="number" min="0" step="0.01" :placeholder="financeOverrideModal.autoIncomeHint">
              </label>
              <label>
                <span>手续费（元，退款退费可填负数）</span>
                <input v-model="financeOverrideModal.feeYuan" type="number" step="0.01" :placeholder="financeOverrideModal.autoFeeHint">
              </label>
            </div>
            <div class="dialog-cost-row">
              <label>
                <span>茶叶成本（元）</span>
                <input v-model="financeOverrideModal.teaCostYuan" type="number" min="0" step="0.01">
              </label>
              <label>
                <span>礼盒成本（元）</span>
                <input v-model="financeOverrideModal.boxCostYuan" type="number" min="0" step="0.01">
              </label>
            </div>
            <div class="dialog-cost-row">
              <label>
                <span>发票情况</span>
                <input v-model="financeOverrideModal.invoiceStatus" placeholder="如：有发票 / 未开票">
              </label>
              <label>
                <span>备注</span>
                <input v-model="financeOverrideModal.remark" placeholder="微信小程序">
              </label>
            </div>
            <label class="wide">
              <span>销售产品 / 会员名</span>
              <input v-model="financeOverrideModal.productSummary">
            </label>
          </template>
          <div class="dialog-actions">
            <button class="secondary-action" type="button" @click="closeFinanceOverrideModal">取消</button>
            <button class="primary-action" type="submit" :disabled="financeOverrideModal.saving">{{ financeOverrideModal.saving ? '保存中…' : '保存校准' }}</button>
          </div>
        </form>
      </div>

      <div v-if="actionDialog.open" class="action-dialog-backdrop" @click.self="cancelActionDialog">
        <form class="action-dialog" role="dialog" aria-modal="true" :aria-label="actionDialog.title" @submit.prevent="submitActionDialog" @keydown.esc.prevent="cancelActionDialog">
          <span class="dialog-kicker">{{ actionDialog.mode === "reason" || actionDialog.mode === "choice_reason" || actionDialog.mode === "balance_adjust" ? "Audit Required" : "Risk Control" }}</span>
          <h2>{{ actionDialog.title }}</h2>
          <p>{{ actionDialog.message }}</p>
          <div v-if="actionDialog.expected" class="confirm-target">
            <span>确认值</span>
            <strong>{{ actionDialog.expected }}</strong>
          </div>
          <label v-if="actionDialog.mode === 'typed' || actionDialog.mode === 'input'" class="wide">
            <span>{{ actionDialog.inputLabel || "输入确认值" }}</span>
            <input v-model="actionDialog.input" autocomplete="off" :placeholder="actionDialog.expected">
          </label>
          <label v-if="actionDialog.mode === 'choice_reason'" class="wide">
            <span>处理方式</span>
            <select v-model="actionDialog.choice">
              <option v-for="item in actionDialog.choices" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
          <label v-if="actionDialog.mode === 'choice_reason' && actionDialog.showAmountWhen && actionDialog.choice === actionDialog.showAmountWhen" class="wide">
            <span>{{ actionDialog.amountLabel || "退款金额（元）" }}</span>
            <input v-model="actionDialog.amount" type="number" min="0.01" step="0.01" :max="actionDialog.maxAmount || undefined" placeholder="请输入退款金额">
          </label>
          <label v-if="actionDialog.mode === 'balance_adjust'" class="wide">
            <span>调整方向</span>
            <select v-model="actionDialog.direction">
              <option value="debit">扣减（顾客消费，如礼盒）</option>
              <option value="credit">增加（补偿 / 赠送）</option>
            </select>
          </label>
          <label v-if="actionDialog.mode === 'balance_adjust'" class="wide">
            <span>金额（元）</span>
            <input v-model="actionDialog.amount" type="number" min="0.01" step="0.01" placeholder="请输入调整金额">
          </label>
          <template v-if="actionDialog.mode === 'balance_adjust' && actionDialog.direction === 'debit'">
            <label class="wide">
              <span>消费产品（选填，进入《会员信息表》）</span>
              <input v-model="actionDialog.productSummary" placeholder="如：纳福礼盒+花香大红袍20泡">
            </label>
            <div class="dialog-cost-row">
              <label>
                <span>茶叶成本（元，选填）</span>
                <input v-model="actionDialog.teaCostYuan" type="number" min="0" step="0.01" placeholder="0">
              </label>
              <label>
                <span>礼盒成本（元，选填）</span>
                <input v-model="actionDialog.boxCostYuan" type="number" min="0" step="0.01" placeholder="0">
              </label>
            </div>
          </template>
          <label v-if="actionDialog.mode === 'reason' || actionDialog.mode === 'choice_reason' || actionDialog.mode === 'balance_adjust'" class="wide">
            <span>操作原因</span>
            <textarea v-model="actionDialog.reason" rows="4" placeholder="写清楚业务原因，后续会进入审计日志"></textarea>
          </label>
          <p v-if="actionDialog.error" class="dialog-error" role="alert">{{ actionDialog.error }}</p>
          <div class="dialog-actions">
            <button class="secondary-action" type="button" @click="cancelActionDialog">{{ actionDialog.cancelText }}</button>
            <button :class="[actionDialog.danger ? 'danger-action' : 'primary-action']" type="submit">{{ actionDialog.confirmText }}</button>
          </div>
        </form>
      </div>
      <div v-if="quickShip.open" class="quick-ship-backdrop" @click.self="closeQuickShipModal(false)">
        <div class="quick-ship-card" role="dialog" aria-modal="true" aria-label="快捷录单号发货">
          <div class="quick-ship-head">
            <div>
              <span class="dialog-kicker">快捷发货</span>
              <h2>{{ quickShip.orderNo || "快递订单发货" }}</h2>
            </div>
            <button class="ghost-button small" type="button" @click="closeQuickShipModal(false)">关闭</button>
          </div>
          <p v-if="quickShip.loading" class="quick-ship-state">正在读取订单信息…</p>
          <p v-if="quickShip.error" class="dialog-error" role="alert">{{ quickShip.error }}</p>
          <p v-if="quickShip.notice" class="quick-ship-notice" role="status">{{ quickShip.notice }}</p>
          <template v-if="quickShip.order">
            <div class="quick-ship-meta">
              <div><span>订单状态</span><strong>{{ quickShip.order.status }}</strong></div>
              <div><span>微信发货</span><strong>{{ wxShippingStatusText(quickShip.order) }}</strong></div>
              <div><span>实付金额</span><strong>¥{{ money(quickShip.order.total) }}</strong></div>
              <div><span>收件人</span><strong>{{ quickShip.order.consignee || "-" }} {{ quickShip.order.phone || "" }}</strong></div>
              <div class="wide"><span>收货地址</span><strong>{{ quickShip.order.address || "-" }}</strong></div>
              <div class="wide">
                <span>商品明细</span>
                <strong>{{ (quickShip.order.items || []).map((i) => `${i.name || '商品'}×${i.quantity || 1}`).join("、") || "-" }}</strong>
              </div>
            </div>
            <form v-if="quickShip.order.status === '待发货' && hasPermission('order.write')" class="quick-ship-form" @submit.prevent="submitQuickShip">
              <label>
                <span>快递公司</span>
                <select v-model="quickShip.trackingCompany">
                  <option v-for="item in EXPRESS_COMPANY_OPTIONS" :key="item.code" :value="item.code">{{ item.label }}（{{ item.code }}）</option>
                </select>
              </label>
              <label>
                <span>快递单号（粘贴可自动识别常见快递）</span>
                <input
                  v-model="quickShip.trackingNo"
                  placeholder="请输入或粘贴快递单号"
                  autocomplete="off"
                  @input="onQuickShipTrackingInput"
                  required
                >
              </label>
              <button class="primary-action quick-ship-submit" type="submit" :disabled="quickShip.submitting">
                {{ quickShip.submitting ? "正在同步微信…" : "确认发货并同步微信" }}
              </button>
            </form>
            <div v-else class="quick-ship-done">
              <p v-if="quickShip.order.trackingNo">已录单号：{{ quickShip.order.trackingCompany || "" }} {{ quickShip.order.trackingNo }}</p>
              <button
                v-if="hasPermission('order.write') && quickShip.order.transactionId && !quickShip.order.wxShippingUploaded"
                class="primary-action quick-ship-submit"
                type="button"
                :disabled="quickShip.submitting"
                @click="retryQuickShipWx"
              >{{ quickShip.submitting ? "同步中…" : "重试同步微信发货" }}</button>
            </div>
          </template>
          <div class="quick-ship-foot">
            <button class="secondary-action" type="button" @click="closeQuickShipModal(true)">在完整后台中查看</button>
          </div>
        </div>
      </div>
      <div v-if="state.loading" class="loading-mask">{{ state.loading }}</div>
      <div :class="['toast', { show: toast.show }]" role="status" aria-live="polite">{{ toast.text }}</div>
    </section>
  </main>
</template>
