import { DEMO_IMAGES as IMG } from "./supplier-demo-images";

/**
 * Sample supplier store for the review/demo account.
 * Everything lives in this module's memory: nothing is read from or written to the
 * server, so demo products and orders can never appear in the real marketplace.
 * Changes last until the app closes or the account signs in again.
 */
type Row = Record<string, any>;
type State = { profile: Row; products: Row[]; orders: Row[]; chats: Row[]; messages: Record<string, Row[]>; store: Row | null; stores: Row[]; reels: Row[]; next: number };
const SELLER = 1, HOUR = 3600000, DAY = 24 * HOUR;

function create(now: number): State {
  const ago = (days: number, hours = 1) => new Date(now - days * DAY - hours * HOUR).toISOString();
  const content = (name: string, imageUrl: string, price: number, unitsPerBox: number, category: string) =>
    ({ name, imageUrl, price, unitsPerBox, category, brand: "Örnek Marka", barcode: "", description: "Demo hesap için hazırlanmış örnek ürün.", minBoxes: 1, leadDays: 2 });
  const product = (id: number, sku: string, stock: number, c: Row, status = "approved", review_note = "") =>
    ({ id, sku, stock, current_price: c.price, live: status === "approved" ? c : null, latest: { id, status, content: c, review_note } });
  const kettle = content("Çelik Çaydanlık Takımı 2,5 L", IMG.kettle, 385, 6, "Mutfak"), glass = content("Cam Bardak 6'lı", IMG.glass, 64.5, 12, "Mutfak");
  const boxes = content("Plastik Saklama Kabı Seti", IMG.boxes, 42, 24, "Ev Gereçleri");
  const line = (productId: number, sku: string, c: Row, n: number) => ({ productId, sku, name: c.name, image: c.imageUrl, boxes: n,
    unitsPerBox: c.unitsPerBox, totalUnits: n * c.unitsPerBox, price: c.price, total: n * c.unitsPerBox * c.price });
  const k = (n: number) => line(1, "DEMO-101", kettle, n), g = (n: number) => line(2, "DEMO-204", glass, n), b = (n: number) => line(3, "DEMO-310", boxes, n);
  const order = (id: number, days: number, items: Row[], company: string, city: string) => ({ id: -id, order_id: id, order_number: "DEMO-2026-" + String(id).padStart(3, "0"),
    created_at: ago(days), status: "paid", subtotal: items.reduce((n, x) => n + x.total, 0), currency: "TRY", delivery_mode: "cargo", payment_method: "card",
    customer_company: company, delivery_address: "Örnek Mahallesi, 1. Sokak No 2, " + city, items });
  return {
    profile: { id: SELLER, owner_user_id: SELLER, company_name: "Demo Tedarikçi", slug: "demo-tedarikci", status: "approved", admin_verified: false,
      is_admin_paused: false, is_holiday: false, holiday_reactivate_at: null },
    products: [product(1, "DEMO-101", 240, kettle), product(2, "DEMO-204", 0, glass), product(3, "DEMO-310", 9, boxes),
      product(4, "DEMO-415", 80, content("Ahşap Kesme Tahtası", IMG.board, 128, 10, "Mutfak"), "rejected", "Fotoğrafta ürün net görünmüyor."),
      product(5, "DEMO-502", 500, content("Silikon Spatula", IMG.spatula, 29.9, 48, "Mutfak"), "pending")],
    orders: [order(18, 0, [k(4), g(10)], "Örnek Züccaciye", "İstanbul"), order(12, 1, [g(10)], "Deneme Market", "Ankara"),
      order(9, 3, [b(2), k(4)], "Örnek Ev Gereçleri", "İzmir"), order(7, 5, [b(2)], "Test Toptan", "Bursa"),
      order(5, 8, [k(4)], "Deneme Market", "Ankara"), order(3, 11, [g(10), b(2)], "Örnek Züccaciye", "İstanbul")],
    chats: [{ id: 7, buyer_user_id: 1204, created_at: ago(0, 4) }, { id: 5, buyer_user_id: 1187, created_at: ago(1) }],
    messages: {
      7: [{ id: 1, author_user_id: 1204, text: "Merhaba, çaydanlık takımı stokta var mı?", created_at: ago(0, 4) },
        { id: 2, author_user_id: SELLER, text: "Merhaba, 40 koli stokta.", created_at: ago(0, 3) },
        { id: 3, author_user_id: 1204, text: "20 koli alırsak ne zaman çıkar?", created_at: ago(0, 2) }],
      5: [{ id: 4, author_user_id: 1187, text: "Teşekkürler, siparişi geçiyorum.", created_at: ago(1) }],
    },
    store: { id: 1, status: "approved", is_live: true, content: { title: "Demo Tedarikçi", tagline: "Mutfak ve ev gereçlerinde örnek toptan mağaza", accent: "#FACC15",
      logoUrl: null, bannerUrl: null, sections: ["banner", "categories", "products", "reels", "about"] } },
    stores: [{ id: "1", status: "approved", is_live: true }], reels: [], next: 100,
  };
}
let state: State | null = null;
export function resetSupplierDemo() { state = null; }
export function isSupplierDemoPath(path: string) {
  return path.startsWith("/api/marketplace/") || path.startsWith("/api/business/ai-products/");
}
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

export function supplierDemo(path: string, method = "GET", rawBody?: unknown, now = Date.now()): unknown {
  const s = state ||= create(now);
  const route = path.split("?")[0].replace("/api/marketplace/", ""), verb = method.toUpperCase();
  const body: Row = typeof rawBody === "string" && rawBody ? JSON.parse(rawBody) : {};
  const find = (id: string) => { const p = s.products.find(x => String(x.id) === id); if (!p) throw new Error("Örnek ürün bulunamadı."); return p; };
  let m: RegExpExecArray | null;
  if (verb === "GET") {
    if (route === "me") return copy(s.profile);
    if (route === "seller/dashboard") return copy({ supplier: s.profile, productCount: s.products.length, followers: 38, conversations: s.chats.length, openQuotes: 0, storeVersions: s.stores, reels: s.reels });
    if (route === "seller/orders") return copy(s.orders);
    if (route === "seller/products") return copy(s.products);
    if (route === "seller/store") return copy(s.store);
    if (route === "conversations") return copy(s.chats.map(c => ({ ...c, latest_message: s.messages[c.id]?.at(-1)?.text || "" })));
    if ((m = /^conversations\/(\d+)\/messages$/.exec(route))) return copy(s.messages[m[1]] || []);
  } else {
    if ((m = /^seller\/products\/(\d+)\/quick$/.exec(route))) { const p = find(m[1]); p.stock = body.stock; p.current_price = body.price; return { ok: true }; }
    if ((m = /^seller\/products\/(\d+)\/revisions$/.exec(route))) {
      const p = find(m[1]); p.latest = { id: s.next++, status: "pending", content: { ...body.product, price: p.current_price }, review_note: "" }; return { productId: p.id };
    }
    if (route === "seller/products") {
      const id = s.next++;
      s.products.unshift({ id, sku: body.sku, stock: body.stock, current_price: body.product.price, live: null, latest: { id, status: "pending", content: body.product, review_note: "" } });
      return { productId: id };
    }
    // The chosen picture stays on the phone and is shown directly from memory.
    if (route === "seller/media") return { url: String(body.dataUrl), mime: "image/jpeg", size: 0 };
    if (route === "seller/store") {
      const version = { id: String(s.next++), status: "pending", is_live: false };
      s.stores.unshift(version); s.store = { ...version, content: body }; return version;
    }
    if (route === "seller/pause") { s.profile.is_admin_paused = false; return { paused: false }; }
    if (route === "seller/settings") {
      if (body.holidayMode) { s.profile.is_holiday = true; s.profile.holiday_reactivate_at = null; }
      else s.profile.holiday_reactivate_at = new Date(now + DAY).toISOString();
      return { holidayMode: s.profile.is_holiday };
    }
    if ((m = /^conversations\/(\d+)\/messages$/.exec(route))) {
      const message = { id: s.next++, author_user_id: SELLER, text: body.text, created_at: new Date(now).toISOString() };
      (s.messages[m[1]] ||= []).push(message); return message;
    }
    if ((m = /^conversations\/(\d+)\/close$/.exec(route))) { const id = m[1]; s.chats = s.chats.filter(c => String(c.id) !== id); return { closed: true }; }
    if (/^seller\/orders\/-?\d+\/pdf-link$/.test(route)) throw new Error("Demo hesapta PDF oluşturulmaz. Gerçek tedarikçi hesabında sipariş PDF'i açılır.");
    if (route.startsWith("seller/video-upload/")) throw new Error("Demo hesapta video yüklenmez.");
    if (path.startsWith("/api/business/ai-products/")) throw new Error("Demo hesapta fotoğraflar yapay zekâya gönderilmez. Ürünü formla ekleyebilirsiniz.");
  }
  throw new Error("Bu işlem demo hesapta kullanılamıyor.");
}
