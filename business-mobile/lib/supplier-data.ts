/** Pure supplier-workspace helpers. No React Native imports, so they run in plain Node tests. */
export type SupplierProfile = {
  id: number; company_name: string; admin_verified?: boolean;
  is_admin_paused: boolean; is_holiday: boolean; holiday_reactivate_at?: string | null;
};
export type ProductContent = {
  name?: string; description?: string; category?: string; brand?: string; barcode?: string;
  imageUrl?: string; price?: number | string; unitsPerBox?: number; minBoxes?: number; leadDays?: number;
};
export type SupplierProduct = {
  id: number | string; sku: string; stock: number; current_price?: number | string | null;
  latest?: { status?: string; content?: ProductContent; review_note?: string | null } | null;
  live?: ProductContent | null;
};
export type StoreVersion = { id: string; status: string; is_live: boolean; review_note?: string | null };
export type SupplierReel = {
  id: string; title: string; video_url: string; thumbnail_url?: string | null;
  product_id?: number | null; status: string; is_live?: boolean; review_note?: string | null;
};
export type SupplierStats = {
  productCount: number; followers: number; conversations: number;
  storeVersions: StoreVersion[]; reels: SupplierReel[];
};

export type ProductState = "live" | "pending" | "rejected";
export function productContent(p: SupplierProduct): ProductContent {
  return p.live || p.latest?.content || {};
}
export function productPrice(p: SupplierProduct): number {
  const value = Number(p.current_price ?? productContent(p).price ?? 0);
  return Number.isFinite(value) ? value : 0;
}
/** The newest version decides: a rejected edit needs attention even while the old one still sells. */
export function productState(p: SupplierProduct): ProductState {
  if (p.latest?.status === "rejected") return "rejected";
  if (p.latest?.status === "pending") return "pending";
  return p.live ? "live" : "pending";
}
export type StockState = "out" | "low" | "ok";
/** Everything sells by the box, so stock below one box cannot fill an order. */
export function stockState(p: SupplierProduct): StockState {
  const stock = Number(p.stock) || 0;
  const box = Math.max(1, Number(productContent(p).unitsPerBox) || 1);
  return stock <= 0 ? "out" : stock < box ? "low" : "ok";
}

const DAY = 86400000;
function startOfDay(time: number) { const d = new Date(time); d.setHours(0, 0, 0, 0); return d.getTime(); }
export type DaySales = { day: number; total: number };
/** Sales per calendar day, oldest first, ending today. */
export function dailySales(orders: Array<{ created_at: string; subtotal: unknown }>, days = 14, now = Date.now()): DaySales[] {
  const today = startOfDay(now);
  const list: DaySales[] = Array.from({ length: days }, (_, i) => {
    const d = new Date(today); d.setDate(d.getDate() - (days - 1 - i)); return { day: d.getTime(), total: 0 };
  });
  for (const order of orders) {
    const time = new Date(order.created_at).getTime();
    if (!Number.isFinite(time)) continue;
    const slot = list.find(x => x.day === startOfDay(time));
    if (slot) slot.total += Number(order.subtotal) || 0;
  }
  return list;
}
export function withinDays(value: string, days: number, now = Date.now()) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) && time >= startOfDay(now) - (days - 1) * DAY && time <= now + DAY;
}

export type TaskTarget = "products:rejected" | "products:out" | "products:low" | "products:new" | "stores" | "settings";
export type SupplierTask = { key: string; tone: "bad" | "warn" | "info"; title: string; detail: string; target: TaskTarget };
/** What the supplier can act on now, most urgent first. */
export function supplierTasks(input: {
  profile: SupplierProfile | null; products: SupplierProduct[] | null; stats: SupplierStats | null;
}): SupplierTask[] {
  const { profile, products, stats } = input;
  const tasks: SupplierTask[] = [];
  if (profile?.is_admin_paused) tasks.push({ key: "paused", tone: "bad", target: "settings",
    title: "Mağazanız satışa kapalı", detail: "Yeniden açmak için mağaza durumuna gidin." });
  if (profile?.is_holiday) tasks.push({ key: "holiday", tone: "warn", target: "settings",
    title: "Tatil modu açık", detail: profile.holiday_reactivate_at ? "Yeniden açılış planlandı." : "Ürünleriniz satışta görünmüyor." });
  if (products) {
    const count = (n: number, text: string) => n + " " + text;
    const rejected = products.filter(p => productState(p) === "rejected").length;
    const out = products.filter(p => p.live && stockState(p) === "out").length;
    const low = products.filter(p => p.live && stockState(p) === "low").length;
    if (rejected) tasks.push({ key: "rejected", tone: "bad", target: "products:rejected",
      title: count(rejected, "ürün düzeltme bekliyor"), detail: "İnceleme notunu okuyup yeniden gönderin." });
    if (out) tasks.push({ key: "out", tone: "bad", target: "products:out",
      title: count(out, "ürünün stoğu bitti"), detail: "Stok girince yeniden sipariş alabilir." });
    if (low) tasks.push({ key: "low", tone: "warn", target: "products:low",
      title: count(low, "üründe bir koliden az stok var"), detail: "Bu ürünler sipariş karşılayamaz." });
    if (!products.length) tasks.push({ key: "first", tone: "info", target: "products:new",
      title: "İlk ürününüzü ekleyin", detail: "Fotoğraf, fiyat ve koli bilgisi yeterli." });
  }
  if (stats && !stats.storeVersions?.length) tasks.push({ key: "store", tone: "info", target: "stores",
    title: "Mağaza vitrininizi hazırlayın", detail: "Logo, kapak görseli ve tanıtım yazısı ekleyin." });
  return tasks;
}
export function parseDecimal(value: string) {
  const text = value.trim().replace(/\s/g, "");
  if (!text) return NaN;
  // "1.250,50" and "1250,50" and "1250.50" are all typed on Turkish keyboards.
  return Number(text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text);
}
