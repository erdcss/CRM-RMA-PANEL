import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import { ensureB2BCartTracking } from "./b2b-abandoned-carts";
import { buildProductReport, type Activity } from "@shared/product-report";

type Query = { query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }> };

/**
 * Sepete ekleme geçmişi. Kayıt veritabanı tetikleyicisiyle tutulur; böylece sepeti
 * hangi servis yazarsa yazsın (B2B sitesi, mobil, panel) sayılır. Aynı müşterinin
 * aynı ürünü aynı gün tekrar eklemesi bir kez sayılır. Kayıt hatası sepeti asla bozmaz.
 */
export const CART_EVENT_SCHEMA_SQL = `
-- Kilit alınamazsa bekleme; yoksa arkadaki sorgular da sıraya girer.
SET LOCAL lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS b2b_cart_events (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  source TEXT NOT NULL,
  day DATE NOT NULL,
  boxes NUMERIC(14,3) NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,product_id,day)
);
CREATE INDEX IF NOT EXISTS b2b_cart_events_day_idx ON b2b_cart_events(day);
CREATE TABLE IF NOT EXISTS b2b_cart_event_meta (
  id INTEGER PRIMARY KEY CHECK(id=1),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO b2b_cart_event_meta(id) VALUES(1) ON CONFLICT(id) DO NOTHING;
CREATE OR REPLACE FUNCTION b2b_log_cart_adds() RETURNS trigger AS $fn$
DECLARE
  old_web JSONB := '[]'::jsonb;
  old_mobile JSONB := '[]'::jsonb;
  old_market JSONB := '[]'::jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    old_web := OLD.web_items; old_mobile := OLD.mobile_items; old_market := OLD.marketplace_items;
  END IF;
  BEGIN
    INSERT INTO b2b_cart_events(user_id,product_id,source,day,boxes)
    SELECT NEW.user_id, added.product_id, MIN(added.source),
           (NOW() AT TIME ZONE 'Europe/Istanbul')::date, MAX(added.quantity)
    FROM (
      SELECT c.source, line.item->>'productId' AS product_id,
             CASE WHEN line.item->>'quantity' ~ '^[0-9]+([.][0-9]+)?$' THEN (line.item->>'quantity')::numeric ELSE 1 END AS quantity,
             (SELECT CASE WHEN previous.item->>'quantity' ~ '^[0-9]+([.][0-9]+)?$' THEN (previous.item->>'quantity')::numeric ELSE 1 END
                FROM jsonb_array_elements(c.before) AS previous(item)
               WHERE previous.item->>'productId' = line.item->>'productId' LIMIT 1) AS previous_quantity
      FROM (VALUES ('web', NEW.web_items, old_web),
                   ('mobile', NEW.mobile_items, old_mobile),
                   ('marketplace', NEW.marketplace_items, old_market)) AS c(source, after, before)
      CROSS JOIN LATERAL jsonb_array_elements(c.after) AS line(item)
    ) AS added
    WHERE added.product_id IS NOT NULL
      AND (added.previous_quantity IS NULL OR added.quantity > added.previous_quantity)
    GROUP BY added.product_id
    ON CONFLICT(user_id,product_id,day) DO UPDATE SET boxes = GREATEST(b2b_cart_events.boxes, EXCLUDED.boxes);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'b2b_log_cart_adds: %', SQLERRM;
  END;
  RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'b2b_customer_carts_log_adds' AND tgrelid = 'b2b_customer_carts'::regclass) THEN
    CREATE TRIGGER b2b_customer_carts_log_adds
      AFTER INSERT OR UPDATE OF web_items, mobile_items, marketplace_items ON b2b_customer_carts
      FOR EACH ROW EXECUTE FUNCTION b2b_log_cart_adds();
  END IF;
END;
$do$;
`;

let ready: Promise<void> | null = null;
export function ensureCartEventSchema() {
  if (!pool) return Promise.reject(new Error("Veritabanı kullanılamıyor"));
  ready ??= ensureB2BCartTracking()
    .then(() => pool!.query(CART_EVENT_SCHEMA_SQL))
    .then(() => undefined)
    .catch(error => { ready = null; throw error; });
  return ready;
}

const istanbulDay = (column: string) => `(${column} AT TIME ZONE 'Europe/Istanbul')::date`;
const between = (column: string) => `${column} >= ($1::date::timestamp AT TIME ZONE 'Europe/Istanbul') AND ${column} < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Istanbul')`;

export async function loadProductActivity(db: Query, from: string, to: string, storeId: number | null) {
  // Bazı tablolar ilk kullanımda oluşturulur; henüz yoksa o bölüm boş döner.
  const existing = new Set<string>((await db.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()",
  )).rows.map(r => r.table_name));
  const run = async (tables: string[], text: string, values: unknown[] = []) =>
    tables.every(t => existing.has(t)) ? (await db.query(text, values)).rows : [];
  const range = [from, to];

  const [b2bProducts, storeProducts, webViews, mobileViews, durations, cartAdds, inCart, favorites, stockAlerts,
    orders, returns, received, invoiceLines, webDays, mobileDays, dailyCarts, webPeople, mobilePeople, stores, started] = await Promise.all([
    run(["b2b_products"], "SELECT id::text AS id, sku, name, is_active AS active, stock FROM b2b_products"),
    run(["dukkan_products"], `SELECT id::text AS id, b2b_product_id, sku, name, unit, stock,
        (deleted_at IS NOT NULL OR archived_at IS NOT NULL) AS hidden
      FROM dukkan_products WHERE ($1::bigint IS NULL OR store_id = $1)`, [storeId]),
    run(["analytics_events"], `SELECT product_id, MAX(NULLIF(event_value,'')) AS name, COUNT(*)::int AS views, COUNT(DISTINCT visitor_id)::int AS people
      FROM analytics_events WHERE event_type='product_view' AND product_id IS NOT NULL AND ${between("created_at")} GROUP BY product_id`, range),
    run(["b2b_customer_usage_events"], `SELECT product_id, MAX(NULLIF(product_name,'')) AS name, COUNT(*)::int AS views, COUNT(DISTINCT user_id)::int AS people
      FROM b2b_customer_usage_events WHERE event_type='product_view' AND platform='mobile' AND product_id IS NOT NULL AND ${between("created_at")} GROUP BY product_id`, range),
    run(["b2b_customer_usage_events"], `SELECT product_id, COALESCE(SUM(duration_seconds),0)::int AS seconds
      FROM b2b_customer_usage_events WHERE event_type='product_duration' AND product_id IS NOT NULL AND ${between("created_at")} GROUP BY product_id`, range),
    run(["b2b_cart_events"], `SELECT product_id, COUNT(*)::int AS adds, COUNT(DISTINCT user_id)::int AS people, SUM(boxes) AS boxes
      FROM b2b_cart_events WHERE day BETWEEN $1::date AND $2::date GROUP BY product_id`, range),
    run(["b2b_customer_carts"], `SELECT line.item->>'productId' AS product_id, COUNT(DISTINCT c.user_id)::int AS people,
        SUM(CASE WHEN line.item->>'quantity' ~ '^[0-9]+([.][0-9]+)?$' THEN (line.item->>'quantity')::numeric ELSE 1 END) AS boxes
      FROM b2b_customer_carts c
      CROSS JOIN LATERAL jsonb_array_elements(c.web_items || c.mobile_items || c.marketplace_items) AS line(item)
      WHERE line.item->>'productId' IS NOT NULL GROUP BY 1`),
    run(["b2b_favorites"], `SELECT CASE WHEN product_kind='marketplace' THEN 'mp-' || product_id::text ELSE product_id::text END AS product_id, COUNT(*)::int AS total
      FROM b2b_favorites WHERE ${between("created_at")} GROUP BY 1`, range),
    run(["b2b_stock_alert_subscriptions"], `SELECT CASE WHEN product_kind='marketplace' THEN 'mp-' || product_id ELSE product_id END AS product_id, COUNT(*)::int AS total
      FROM b2b_stock_alert_subscriptions WHERE status <> 'cancelled' AND ${between("created_at")} GROUP BY 1`, range),
    // to_jsonb: sevk durumu sütunu bazı kurulumlarda sonradan eklenir.
    run(["b2b_orders"], `SELECT o.id::text AS id, o.status, o.payment_method, o.payment_status, o.total_amount, o.user_id, o.items,
        o.cancel_requested_at, to_jsonb(o)->>'fulfillment_status' AS fulfillment_status, ${istanbulDay("o.created_at")}::text AS day
      FROM b2b_orders o WHERE ${between("o.created_at")} AND COALESCE(o.order_number,'') !~* '^(DEMO|TEST|SAMPLE)-'`, range),
    run(["b2b_returns", "b2b_orders"], `SELECT r.status, o.items FROM b2b_returns r
      JOIN b2b_orders o ON o.order_number = r.order_number AND o.user_id = r.user_id
      WHERE ${between("r.created_at")} AND COALESCE(o.order_number,'') !~* '^(DEMO|TEST|SAMPLE)-'`, range),
    run(["dukkan_b2b_return_receipts", "dukkan_b2b_return_receipt_lines"], `SELECT l.product_id::text AS product_id, SUM(l.quantity) AS quantity
      FROM dukkan_b2b_return_receipt_lines l JOIN dukkan_b2b_return_receipts r ON r.return_id = l.return_id
      WHERE ${between("r.created_at")} AND ($3::bigint IS NULL OR r.store_id = $3) GROUP BY l.product_id`, [...range, storeId]),
    // B2B siparişinden kesilen faturalar siparişlerde sayıldığı için burada tekrar sayılmaz.
    run(["dukkan_invoices", "dukkan_invoice_lines"], `SELECT l.product_id::text AS product_id, i.kind, SUM(l.quantity) AS quantity, SUM(l.line_total) AS total
      FROM dukkan_invoice_lines l JOIN dukkan_invoices i ON i.id = l.invoice_id
      WHERE i.status='posted' AND to_jsonb(i)->>'b2b_order_id' IS NULL AND i.issued_at BETWEEN $1::date AND $2::date
        AND ($3::bigint IS NULL OR i.store_id = $3) GROUP BY l.product_id, i.kind`, [...range, storeId]),
    run(["analytics_events"], `SELECT ${istanbulDay("created_at")}::text AS day, COUNT(*)::int AS views FROM analytics_events
      WHERE event_type='product_view' AND ${between("created_at")} GROUP BY 1`, range),
    run(["b2b_customer_usage_events"], `SELECT ${istanbulDay("created_at")}::text AS day, COUNT(*)::int AS views FROM b2b_customer_usage_events
      WHERE event_type='product_view' AND platform='mobile' AND ${between("created_at")} GROUP BY 1`, range),
    run(["b2b_cart_events"], "SELECT day::text AS day, COUNT(*)::int AS adds FROM b2b_cart_events WHERE day BETWEEN $1::date AND $2::date GROUP BY day", range),
    run(["analytics_events"], `SELECT COUNT(DISTINCT visitor_id)::int AS total FROM analytics_events
      WHERE event_type='product_view' AND ${between("created_at")}`, range),
    run(["b2b_customer_usage_events"], `SELECT COUNT(DISTINCT user_id)::int AS total FROM b2b_customer_usage_events
      WHERE event_type='product_view' AND platform='mobile' AND ${between("created_at")}`, range),
    run(["dukkan_stores"], "SELECT id::text AS id, name FROM dukkan_stores ORDER BY id"),
    run(["b2b_cart_event_meta"], `SELECT ${istanbulDay("started_at")}::text AS day FROM b2b_cart_event_meta WHERE id=1`),
  ]);

  const daily = new Map<string, { day: string; views: number; cartAdds: number }>();
  const day = (key: string) => {
    let entry = daily.get(key);
    if (!entry) daily.set(key, entry = { day: key, views: 0, cartAdds: 0 });
    return entry;
  };
  for (const row of [...webDays, ...mobileDays]) day(row.day).views += Number(row.views);
  for (const row of dailyCarts) day(row.day).cartAdds = Number(row.adds);

  const activity: Activity = {
    b2bProducts, storeProducts, webViews, mobileViews, durations, cartAdds, inCart, favorites, stockAlerts,
    orders, returns, received, invoiceLines, daily: [...daily.values()],
  };
  return {
    activity,
    visitors: Number(webPeople[0]?.total || 0) + Number(mobilePeople[0]?.total || 0),
    stores: stores as { id: string; name: string }[],
    cartTrackingSince: (started[0]?.day as string) || null,
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function parseReportRange(from: unknown, to: unknown) {
  const a = String(from || ""), b = String(to || "");
  const valid = (v: string) => DAY.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().startsWith(v);
  if (!valid(a) || !valid(b)) return null;
  const days = (Date.parse(b) - Date.parse(a)) / 86_400_000;
  return days >= 0 && days <= 1100 ? { from: a, to: b } : null;
}

export function registerProductReportRoutes(app: Express, requireAdmin: RequestHandler) {
  // Sayım, ilk rapor açılışını beklemeden sunucu başlarken başlar.
  // Kilit yüzünden kurulamazsa birkaç kez daha denenir.
  const start = (left: number) => void ensureCartEventSchema().catch(error => {
    console.error("Cart event schema failed:", error);
    if (left > 0) setTimeout(() => start(left - 1), 60_000).unref();
  });
  if (pool) start(5);

  app.get("/api/admin/product-report", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const range = parseReportRange(req.query.from, req.query.to);
    if (!range) return res.status(400).json({ error: "Geçerli bir tarih aralığı seçin" });
    const storeText = String(req.query.storeId || "");
    if (storeText && !/^\d{1,12}$/.test(storeText)) return res.status(400).json({ error: "Geçersiz mağaza" });
    if (!pool) return res.status(503).json({ error: "Veritabanı kullanılamıyor" });
    try {
      await ensureCartEventSchema().catch(error => console.error("Cart event schema failed:", error));
      const { activity, ...meta } = await loadProductActivity(pool, range.from, range.to, storeText ? Number(storeText) : null);
      return res.json({ ...range, ...meta, ...buildProductReport(activity), generatedAt: new Date().toISOString() });
    } catch (error) {
      console.error("Product report failed:", error);
      return res.status(500).json({ error: "Ürün raporu hazırlanamadı" });
    }
  });
}
