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
  const catalog = [
    { id: 1, sku: "DEMO-101", stock: 240, c: content("Çelik Çaydanlık Takımı 2,5 L", IMG.kettle, 385, 6, "Mutfak") },
    { id: 2, sku: "DEMO-204", stock: 0, c: content("Cam Bardak 6'lı", IMG.glass, 64.5, 12, "Mutfak") },
    { id: 3, sku: "DEMO-310", stock: 9, c: content("Plastik Saklama Kabı Seti", IMG.boxes, 42, 24, "Ev Gereçleri") },
    { id: 4, sku: "DEMO-118", stock: 180, c: content("Döküm Tencere 24 cm", IMG.pot, 640, 4, "Mutfak") },
    { id: 5, sku: "DEMO-126", stock: 312, c: content("Granit Tava 28 cm", IMG.pan, 295, 8, "Mutfak") },
    { id: 6, sku: "DEMO-233", stock: 420, c: content("Çelik Termos 1 L", IMG.thermos, 210, 12, "Mutfak") },
    { id: 7, sku: "DEMO-245", stock: 150, c: content("Porselen Tabak 12'li", IMG.plates, 480, 4, "Mutfak") },
    { id: 8, sku: "DEMO-251", stock: 96, c: content("Çatal Kaşık Bıçak Seti", IMG.cutlery, 520, 6, "Mutfak") },
    { id: 9, sku: "DEMO-327", stock: 600, c: content("Temizlik Kovası 12 L", IMG.bucket, 58, 24, "Ev Gereçleri") },
    { id: 10, sku: "DEMO-402", stock: 0, c: content("Pamuklu Havlu 3'lü", IMG.towels, 175, 10, "Ev Tekstili") },
  ];
  const pick = (id: number, boxes: number): Row => {
    const { sku, c } = catalog[id - 1];
    return { productId: id, sku, name: c.name, image: c.imageUrl, boxes, unitsPerBox: c.unitsPerBox, totalUnits: boxes * c.unitsPerBox, price: c.price, total: boxes * c.unitsPerBox * c.price };
  };
  const buyers = [["Örnek Züccaciye", "Başakşehir, İstanbul"], ["Deneme Market", "Çankaya, Ankara"], ["Örnek Ev Gereçleri", "Konak, İzmir"], ["Test Toptan", "Nilüfer, Bursa"],
    ["Örnek Mutfak Dünyası", "Muratpaşa, Antalya"], ["Deneme Hediyelik", "Selçuklu, Konya"]];
  // [days ago, buyer, [product, boxes]...] newest first
  const plan: Array<[number, number, Array<[number, number]>]> = [
    [0, 0, [[1, 4], [6, 5]]], [0, 4, [[4, 3], [5, 4]]], [1, 1, [[7, 6]]], [1, 2, [[9, 8], [3, 4]]], [2, 3, [[5, 5], [8, 2]]], [3, 0, [[6, 6]]], [3, 5, [[1, 3], [2, 10]]],
    [4, 4, [[8, 4], [7, 3]]], [5, 1, [[9, 10]]], [5, 2, [[4, 2], [1, 2]]], [6, 3, [[10, 6]]], [7, 0, [[2, 12]]], [8, 5, [[5, 3], [6, 4]]], [9, 1, [[1, 4]]], [10, 4, [[3, 6], [9, 5]]],
    [11, 2, [[7, 4]]], [12, 3, [[8, 3]]], [13, 0, [[10, 4], [2, 6]]], [16, 1, [[4, 3]]], [19, 5, [[6, 8]]], [22, 2, [[1, 5], [5, 2]]], [26, 4, [[9, 12]]],
  ];
  const orders = plan.map(([days, buyer, lines], i) => {
    const id = 48 - i, items = lines.map(([p, n]) => pick(p, n)), [company, place] = buyers[buyer];
    return { id: -id, order_id: id, order_number: "DEMO-2026-" + String(id).padStart(3, "0"), created_at: ago(days, 1 + (i % 2) * 2), status: "paid",
      subtotal: items.reduce((n, x) => n + x.total, 0), currency: "TRY", delivery_mode: ["cargo", "freight", "warehouse"][i % 3], payment_method: i % 2 ? "bank_transfer" : "card",
      customer_company: company, delivery_address: "Örnek Mahallesi, 1. Sokak No 2, " + place, items };
  });
  // Each chat: buyer id, days ago, texts; the buyer writes first and sides alternate.
  const talks: Array<[number, number, string[]]> = [
    [1204, 0, ["Merhaba, çaydanlık takımı stokta var mı?", "Merhaba, 40 koli stokta.", "20 koli alırsak ne zaman çıkar?"]],
    [1251, 0, ["Granit tavanın 24 cm boyu da var mı?"]],
    [1187, 1, ["Dünkü sipariş yola çıktı mı?", "Evet, bu sabah kargoya verildi.", "Teşekkürler, elinize sağlık."]],
    [1163, 2, ["Porselen tabakta karışık desen olur mu?", "Koli içinde tek desen gönderiyoruz.", "Anladım, 6 koli sipariş geçtim."]],
    [1140, 3, ["Termosların garantisi ne kadar?", "2 yıl garantili."]],
    [1122, 5, ["Havlular ne zaman stoğa girer?", "Haftaya bekliyoruz, girince haber veririm."]],
  ];
  const messages: Record<string, Row[]> = {};
  const chats = talks.map(([buyer, days, texts], i) => {
    const id = 20 - i;
    messages[id] = texts.map((text, k) => ({ id: id * 10 + k, author_user_id: k % 2 ? SELLER : buyer, text, created_at: ago(days, 1 + texts.length - k) }));
    return { id, buyer_user_id: buyer, created_at: messages[id][0].created_at };
  });
  return {
    profile: { id: SELLER, owner_user_id: SELLER, company_name: "Demo Tedarikçi", slug: "demo-tedarikci", status: "approved", admin_verified: false,
      is_admin_paused: false, is_holiday: false, holiday_reactivate_at: null },
    products: [...catalog.map(x => product(x.id, x.sku, x.stock, x.c)),
      product(11, "DEMO-415", 80, content("Ahşap Kesme Tahtası", IMG.board, 128, 10, "Mutfak"), "rejected", "Fotoğrafta ürün net görünmüyor."),
      product(12, "DEMO-502", 500, content("Silikon Spatula", IMG.spatula, 29.9, 48, "Mutfak"), "pending")],
    orders, chats, messages,
    store: { id: 1, status: "approved", is_live: true, content: { title: "Demo Tedarikçi", tagline: "Mutfak ve ev gereçlerinde örnek toptan mağaza", accent: "#FACC15",
      logoUrl: IMG.logo, bannerUrl: IMG.banner, sections: ["banner", "categories", "products", "reels", "about"] } },
    stores: [{ id: "1", status: "approved", is_live: true }],
    reels: [{ id: "1", title: "Döküm tencere tanıtımı", video_url: "", thumbnail_url: IMG.pot, status: "approved", is_live: true },
      { id: "2", title: "Termos sıcaklık testi", video_url: "", thumbnail_url: IMG.thermos, status: "approved", is_live: true },
      { id: "3", title: "Yeni sezon tabaklar", video_url: "", thumbnail_url: IMG.plates, status: "pending", is_live: false }],
    next: 500,
  };
}
let state: State | null = null;
export function resetSupplierDemo() { state = null; }
export function isSupplierDemoPath(path: string) {
  return path.startsWith("/api/marketplace/") || path.startsWith("/api/business/ai-products/");
}
/** The supplier login given to App Review. It signs in normally but only ever sees the sample store. */
const DEMO_SUPPLIER_EMAILS = new Set(["e2943592@gmail.com"]);
export function withDemoRole<T extends { role: string; email?: string | null; username?: string }>(user: T): T {
  const demo = user.role === "b2b_seller" && [user.email, user.username].some(x => DEMO_SUPPLIER_EMAILS.has(String(x || "").trim().toLowerCase()));
  return demo ? { ...user, role: "business_reviewer" } : user;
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
    if (route === "seller/dashboard") return copy({ supplier: s.profile, productCount: s.products.length, followers: 246, conversations: s.chats.length, openQuotes: 0, storeVersions: s.stores, reels: s.reels });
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
    if ((m = /^seller\/reels\/(\d+)$/.exec(route)) && verb === "DELETE") { const id = m[1]; s.reels = s.reels.filter(r => String(r.id) !== id); return { deleted: true }; }
    if (route.startsWith("seller/video-upload/")) throw new Error("Demo hesapta video yüklenmez.");
    if (path.startsWith("/api/business/ai-products/")) throw new Error("Demo hesapta fotoğraflar yapay zekâya gönderilmez. Ürünü formla ekleyebilirsiniz.");
  }
  throw new Error("Bu işlem demo hesapta kullanılamıyor.");
}
