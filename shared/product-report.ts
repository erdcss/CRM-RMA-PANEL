// Ürün raporu: ham kayıtları ürün bazında toplayan saf hesaplar (sunucu, arayüz ve PDF ortak kullanır).
import { fulfillmentStatus } from "./b2b-order-fulfillment";

export const METRICS = [
  "views", "webViews", "mobileViews", "visitors", "seconds",
  "cartAdds", "cartCustomers", "cartBoxes", "inCartCustomers", "inCartBoxes",
  "favorites", "stockAlerts",
  "soldOrders", "soldBoxes", "soldUnits", "revenue", "buyers",
  "pendingOrders", "pendingUnits", "failedOrders", "failedUnits", "cancelledOrders", "cancelledUnits",
  "cancelRequested", "preparingOrders", "shippedOrders",
  "returnRequests", "returnPending", "returnApproved", "returnRejected", "returnedUnits",
  "storeSoldQty", "storeRevenue", "storeReturnQty", "purchaseQty", "purchaseReturnQty",
] as const;
export type Metric = (typeof METRICS)[number];
export type ProductRow = Record<Metric, number> & {
  key: string; sku: string; name: string;
  channel: "b2b" | "store" | "supplier";
  active: boolean | null; stock: number | null; unit: string;
};
export type OrderBucket = "paid" | "pending" | "failed" | "cancelled" | "other";
export const ORDER_BUCKET_LABELS: Record<OrderBucket, string> = {
  paid: "Satın alındı (ödeme onaylı)",
  pending: "Ödeme bekliyor",
  failed: "Ödeme tamamlanmadı",
  cancelled: "İptal edildi",
  other: "Diğer",
};
export type OrderInput = {
  id: string; status?: string | null; payment_method?: string | null; payment_status?: string | null;
  fulfillment_status?: string | null; cancel_requested_at?: unknown; total_amount?: unknown;
  user_id?: unknown; items?: unknown; day?: string;
};
export type Activity = {
  b2bProducts: { id: string; sku: string | null; name: string; active: boolean | null; stock: unknown }[];
  storeProducts: { id: string; b2b_product_id: string | null; sku: string | null; name: string; unit: string | null; stock: unknown; hidden: boolean }[];
  webViews: { product_id: string; name: string | null; views: unknown; people: unknown }[];
  mobileViews: { product_id: string; name: string | null; views: unknown; people: unknown }[];
  durations: { product_id: string; seconds: unknown }[];
  cartAdds: { product_id: string; adds: unknown; people: unknown; boxes: unknown }[];
  inCart: { product_id: string; people: unknown; boxes: unknown }[];
  favorites: { product_id: string; total: unknown }[];
  stockAlerts: { product_id: string; total: unknown }[];
  orders: OrderInput[];
  returns: { status: string | null; items: unknown }[];
  received: { product_id: string; quantity: unknown }[];
  invoiceLines: { product_id: string; kind: string; quantity: unknown; total: unknown }[];
  daily: { day: string; views: number; cartAdds: number }[];
};

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const round = (value: number) => Math.round(value * 1000) / 1000;
const low = (value: unknown) => String(value || "").trim().toLowerCase();

export function orderBucket(order: OrderInput): OrderBucket {
  const status = low(order.status), method = low(order.payment_method), payment = low(order.payment_status);
  if (["cancelled", "canceled", "rejected", "refunded"].includes(status) || low(order.fulfillment_status) === "cancelled") return "cancelled";
  if (status === "payment_failed" || ["failure", "failed"].includes(payment)) return "failed";
  if ((method === "card" && payment === "success") || (method === "bank_transfer" && payment === "bank_confirmed")) return "paid";
  if (method === "bank_transfer") return "pending";
  if (status === "payment_pending") return "failed"; // kart ekranında kalan, ödenmemiş sipariş
  return "other";
}

type Line = { productId: string; name: string; sku: string; boxes: number; units: number; total: number; supplier: boolean };
export function orderLines(items: unknown): Line[] {
  if (!Array.isArray(items)) return [];
  const merged = new Map<string, Line>();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const productId = String(item.productId ?? "").trim();
    if (!productId) continue;
    const boxes = num(item.quantity);
    const units = num(item.totalUnits) || boxes * (num(item.unitsPerBox) || 1);
    const total = num(item.total) || num(item.unitPrice) * units;
    const current = merged.get(productId);
    if (current) {
      current.boxes += boxes; current.units += units; current.total += total;
    } else {
      merged.set(productId, {
        productId, boxes, units, total,
        name: String(item.name || "Ürün"), sku: String(item.sku || ""),
        supplier: productId.startsWith("mp-") || Boolean(item.supplierId),
      });
    }
  }
  return [...merged.values()];
}

export function buildProductReport(data: Activity) {
  const rows = new Map<string, ProductRow>();
  const make = (key: string, seed: Partial<ProductRow>) => {
    let row = rows.get(key);
    if (!row) {
      row = {
        ...(Object.fromEntries(METRICS.map(m => [m, 0])) as Record<Metric, number>),
        key, sku: "", name: "", channel: "b2b", active: null, stock: null, unit: "adet", ...seed,
      };
      rows.set(key, row);
    }
    return row;
  };
  for (const p of data.b2bProducts) make(p.id, { sku: p.sku || "", name: p.name, active: p.active !== false });

  // Mağaza stok kartları B2B ürününe bağlıysa aynı satırda toplanır.
  const storeKey = new Map<string, string>();
  for (const p of data.storeProducts) {
    const linked = p.b2b_product_id && rows.has(p.b2b_product_id) ? p.b2b_product_id : null;
    const key = linked || "d-" + p.id;
    storeKey.set(p.id, key);
    if (p.hidden) continue;
    const row = make(key, { sku: p.sku || "", name: p.name, channel: "store", unit: p.unit || "adet" });
    row.stock = round((row.stock || 0) + num(p.stock));
  }
  for (const p of data.b2bProducts) {
    const row = rows.get(p.id)!;
    if (row.stock === null && p.stock !== null && p.stock !== undefined) row.stock = num(p.stock);
  }

  // Katalogda artık olmayan veya tedarikçiye ait ürünler de kaybolmasın.
  const b2bRow = (id: string, name?: string | null, sku?: string) => {
    const supplier = id.startsWith("mp-");
    const row = make(id, { name: name || "", sku: sku || "", channel: supplier ? "supplier" : "b2b" });
    if (!row.name && name) row.name = name;
    if (!row.sku && sku) row.sku = sku;
    return row;
  };
  for (const v of data.webViews) {
    const row = b2bRow(v.product_id, v.name);
    row.webViews += num(v.views); row.views += num(v.views); row.visitors += num(v.people);
  }
  for (const v of data.mobileViews) {
    const row = b2bRow(v.product_id, v.name);
    row.mobileViews += num(v.views); row.views += num(v.views); row.visitors += num(v.people);
  }
  for (const d of data.durations) b2bRow(d.product_id).seconds += num(d.seconds);
  for (const c of data.cartAdds) {
    const row = b2bRow(c.product_id);
    row.cartAdds += num(c.adds); row.cartCustomers += num(c.people); row.cartBoxes += num(c.boxes);
  }
  for (const c of data.inCart) {
    const row = b2bRow(c.product_id);
    row.inCartCustomers += num(c.people); row.inCartBoxes += num(c.boxes);
  }
  for (const f of data.favorites) b2bRow(f.product_id).favorites += num(f.total);
  for (const s of data.stockAlerts) b2bRow(s.product_id).stockAlerts += num(s.total);

  const buyers = new Map<string, Set<string>>();
  const orderSummary = Object.fromEntries(
    (Object.keys(ORDER_BUCKET_LABELS) as OrderBucket[]).map(k => [k, { count: 0, amount: 0 }]),
  ) as Record<OrderBucket, { count: number; amount: number }>;
  let cancelRequestedOrders = 0, preparingOrders = 0, shippedOrders = 0;
  const dailySold = new Map<string, number>();
  for (const order of data.orders) {
    const bucket = orderBucket(order);
    orderSummary[bucket].count += 1;
    orderSummary[bucket].amount += num(order.total_amount);
    const lines = orderLines(order.items);
    const listTotal = lines.reduce((sum, line) => sum + line.total, 0);
    // Havale iskontosu satırlara oransal dağıtılır; kart vade farkı ürün cirosuna eklenmez.
    const factor = listTotal > 0 && num(order.total_amount) > 0 ? Math.min(1, num(order.total_amount) / listTotal) : 1;
    const cancelAsked = Boolean(order.cancel_requested_at) || low(order.status) === "cancel_requested";
    const shipping = bucket === "paid" ? fulfillmentStatus(order) : null;
    if (cancelAsked && bucket !== "cancelled") cancelRequestedOrders += 1;
    if (shipping === "preparing") preparingOrders += 1;
    if (shipping === "shipped") shippedOrders += 1;
    for (const line of lines) {
      const row = b2bRow(line.productId, line.name, line.sku);
      if (line.supplier) row.channel = "supplier";
      if (cancelAsked && bucket !== "cancelled") row.cancelRequested += 1;
      if (bucket === "paid") {
        row.soldOrders += 1; row.soldBoxes += line.boxes; row.soldUnits += line.units; row.revenue += line.total * factor;
        const set = buyers.get(row.key) || new Set<string>();
        set.add(String(order.user_id ?? "order-" + order.id));
        buyers.set(row.key, set);
        if (shipping === "preparing") row.preparingOrders += 1;
        if (shipping === "shipped") row.shippedOrders += 1;
        if (order.day) dailySold.set(order.day, (dailySold.get(order.day) || 0) + line.units);
      } else if (bucket === "pending") { row.pendingOrders += 1; row.pendingUnits += line.units; }
      else if (bucket === "failed") { row.failedOrders += 1; row.failedUnits += line.units; }
      else if (bucket === "cancelled") { row.cancelledOrders += 1; row.cancelledUnits += line.units; }
    }
  }
  for (const [key, set] of buyers) rows.get(key)!.buyers = set.size;

  const returnSummary = { total: 0, pending: 0, approved: 0, rejected: 0 };
  for (const request of data.returns) {
    const status = low(request.status);
    const kind = status === "approved" || status === "completed" ? "approved" : status === "rejected" ? "rejected" : "pending";
    returnSummary.total += 1;
    returnSummary[kind] += 1;
    for (const line of orderLines(request.items)) {
      const row = b2bRow(line.productId, line.name, line.sku);
      row.returnRequests += 1;
      if (kind === "approved") row.returnApproved += 1;
      else if (kind === "rejected") row.returnRejected += 1;
      else row.returnPending += 1;
    }
  }
  for (const r of data.received) {
    const row = rows.get(storeKey.get(r.product_id) || "");
    if (row) row.returnedUnits += num(r.quantity);
  }
  for (const line of data.invoiceLines) {
    const row = rows.get(storeKey.get(line.product_id) || "");
    if (!row) continue;
    if (line.kind === "sale") { row.storeSoldQty += num(line.quantity); row.storeRevenue += num(line.total); }
    else if (line.kind === "sale_return") { row.storeReturnQty += num(line.quantity); row.storeRevenue -= num(line.total); }
    else if (line.kind === "purchase") row.purchaseQty += num(line.quantity);
    else if (line.kind === "purchase_return") row.purchaseReturnQty += num(line.quantity);
  }

  const products = [...rows.values()].map(row => {
    for (const m of METRICS) row[m] = round(row[m]);
    if (!row.name) row.name = "Silinmiş ürün #" + row.key;
    return row;
  });
  const days = new Map(data.daily.map(d => [d.day, { ...d, soldUnits: 0 }]));
  for (const [day, units] of dailySold) {
    const entry = days.get(day) || { day, views: 0, cartAdds: 0, soldUnits: 0 };
    entry.soldUnits = round(units);
    days.set(day, entry);
  }
  return {
    products,
    orderSummary,
    cancelRequestedOrders, preparingOrders, shippedOrders,
    returnSummary,
    daily: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}

export function reportTotals(products: ProductRow[]) {
  const totals = Object.fromEntries(METRICS.map(m => [m, 0])) as Record<Metric, number>;
  for (const row of products) for (const m of METRICS) totals[m] += row[m];
  for (const m of METRICS) totals[m] = round(totals[m]);
  return totals;
}

export const hasActivity = (row: ProductRow) => METRICS.some(m => m !== "inCartCustomers" && m !== "inCartBoxes" && row[m] !== 0);
