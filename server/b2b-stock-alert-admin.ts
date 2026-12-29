import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import { ensureB2BStockAlertTables, STOCK_ALERT_TITLE, stockAlertBody } from "./b2b-stock-alerts";
import { sendPushToUsers } from "./push-notifications";

const PRODUCT_JOIN = `
  LEFT JOIN b2b_products b ON s.product_kind='b2b' AND b.id::text=s.product_id
  LEFT JOIN mp_products m ON s.product_kind='marketplace' AND m.id::text=s.product_id
  LEFT JOIN LATERAL (SELECT v.content FROM mp_product_versions v WHERE v.product_id=m.id AND v.is_live=TRUE LIMIT 1) v ON TRUE`;
const PRODUCT_NAME = "COALESCE(b.name,v.content->>'name','Silinmiş ürün')";
const PRODUCT_SKU = "COALESCE(b.sku,v.content->>'sku','')";
const REQUESTED_AT = "COALESCE(s.requested_at,s.created_at)";
const CUSTOMER = "COALESCE(NULLIF(TRIM(u.company_name),''),u.email,u.username)";

function dateParam(value: unknown): string | null {
  const text = String(value || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) ? text : null;
}

export function registerB2BStockAlertAdmin(
  app: Express,
  requireAdmin: RequestHandler,
  requireSuperAdmin: RequestHandler,
  currentUserId: (req: any) => number | undefined,
) {
  app.get("/api/admin/b2b-stock-alerts", requireAdmin, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const search = String(req.query.q || "").trim().slice(0, 100);
    const params = [
      search ? "%" + search.replace(/[\\%_]/g, "\\$&") + "%" : null,
      dateParam(req.query.from),
      dateParam(req.query.to),
    ];
    const productFilter = `($1::text IS NULL OR ${PRODUCT_NAME} ILIKE $1 OR ${PRODUCT_SKU} ILIKE $1)`;
    // Days are Turkish days, whatever time zone the server runs in.
    const between = (column: string) =>
      `($2::date IS NULL OR ${column} >= ($2::date)::timestamp AT TIME ZONE 'Europe/Istanbul')
       AND ($3::date IS NULL OR ${column} < ($3::date+1)::timestamp AT TIME ZONE 'Europe/Istanbul')`;
    try {
      await ensureB2BStockAlertTables();
      const [summary, products, waiting, sent, failed] = await Promise.all([
        pool.query(`SELECT
          (SELECT count(*)::int FROM b2b_stock_alert_subscriptions WHERE status IN ('active','processing')) AS waiting,
          (SELECT count(DISTINCT (product_kind,product_id))::int FROM b2b_stock_alert_subscriptions WHERE status IN ('active','processing')) AS products,
          (SELECT count(*)::int FROM b2b_notifications WHERE event_key='stock_replenished') AS notified,
          (SELECT count(*)::int FROM b2b_stock_alert_deliveries WHERE status IN ('pending','sending')) AS queued,
          (SELECT count(*)::int FROM b2b_stock_alert_deliveries WHERE status='failed') AS failed`),
        pool.query(`SELECT s.product_kind AS kind,s.product_id AS id,${PRODUCT_NAME} AS name,${PRODUCT_SKU} AS sku,
            COALESCE(b.stock,m.stock,0)::int AS stock,
            count(*)::int AS waiting,min(${REQUESTED_AT}) AS first_request,max(${REQUESTED_AT}) AS last_request
          FROM b2b_stock_alert_subscriptions s ${PRODUCT_JOIN}
          WHERE s.status IN ('active','processing') AND ${productFilter} AND ${between(REQUESTED_AT)}
          GROUP BY 1,2,3,4,5 ORDER BY waiting DESC,first_request LIMIT 200`, params),
        pool.query(`SELECT s.id::text AS id,s.product_kind AS kind,s.product_id,${PRODUCT_NAME} AS product,${PRODUCT_SKU} AS sku,
            ${CUSTOMER} AS customer,u.email,${REQUESTED_AT} AS requested_at
          FROM b2b_stock_alert_subscriptions s JOIN users u ON u.id=s.user_id ${PRODUCT_JOIN}
          WHERE s.status IN ('active','processing') AND ${productFilter} AND ${between(REQUESTED_AT)}
          ORDER BY requested_at DESC LIMIT 300`, params),
        pool.query(`SELECT n.id::text AS id,${PRODUCT_NAME} AS product,${PRODUCT_SKU} AS sku,${CUSTOMER} AS customer,u.email,
            n.created_at AS sent_at,n.read_at,
            count(d.id)::int AS devices,
            count(d.id) FILTER (WHERE d.status IN ('accepted','delivered'))::int AS accepted,
            count(d.id) FILTER (WHERE d.status IN ('pending','sending'))::int AS queued,
            count(d.id) FILTER (WHERE d.status='failed')::int AS failed
          FROM b2b_notifications n JOIN users u ON u.id=n.user_id
          JOIN b2b_stock_alert_subscriptions s ON n.dedupe_key LIKE 'restock:'||s.id||':%' AND s.user_id=n.user_id
          LEFT JOIN b2b_stock_alert_deliveries d ON d.notification_id=n.id ${PRODUCT_JOIN}
          WHERE n.event_key='stock_replenished' AND ${productFilter} AND ${between("n.created_at")}
          GROUP BY n.id,b.name,b.sku,v.content,u.company_name,u.email,u.username
          ORDER BY n.created_at DESC LIMIT 200`, params),
        pool.query(`SELECT d.id::text AS id,${PRODUCT_NAME} AS product,${PRODUCT_SKU} AS sku,${CUSTOMER} AS customer,u.email,
            d.attempts,d.last_error AS error,d.updated_at AS failed_at
          FROM b2b_stock_alert_deliveries d JOIN users u ON u.id=d.user_id
          JOIN b2b_stock_alert_subscriptions s ON s.id=d.subscription_id ${PRODUCT_JOIN}
          WHERE d.status='failed' AND ${productFilter} AND ${between("d.updated_at")}
          ORDER BY d.updated_at DESC LIMIT 200`, params),
      ]);
      res.setHeader("Cache-Control", "no-store");
      return res.json({
        summary: summary.rows[0], products: products.rows, waiting: waiting.rows, sent: sent.rows, failed: failed.rows,
      });
    } catch (error) {
      console.error("Stock alert admin load failed", error);
      return res.status(500).json({ error: "Stok bildirim talepleri yüklenemedi" });
    }
  });

  // Müşterilerin Çalışkan B2B uygulamasında bildirim alabilen hesapları.
  const TEST_TARGETS = `SELECT u.id, ${CUSTOMER} AS customer, count(*)::int AS devices
    FROM mobile_push_tokens t JOIN users u ON u.id=t.user_id
    WHERE t.app='b2b' AND t.active=TRUE AND t.session_active=TRUE AND u.is_active=1 AND u.role='b2b_customer'
    GROUP BY u.id ORDER BY max(t.updated_at) DESC`;

  app.get("/api/admin/b2b-stock-alerts/test-targets", requireSuperAdmin, async (_req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    try {
      await ensureB2BStockAlertTables();
      res.setHeader("Cache-Control", "no-store");
      return res.json((await pool.query(TEST_TARGETS)).rows);
    } catch (error) {
      console.error("Stock alert test targets failed", error);
      return res.status(500).json({ error: "Test hesapları yüklenemedi" });
    }
  });

  /**
   * The test goes to the same app a real stock notice goes to: Çalışkan B2B, on the one
   * customer account the super admin picks. Never to the Business app.
   */
  app.post("/api/admin/b2b-stock-alerts/test", requireSuperAdmin, async (req, res) => {
    if (!currentUserId(req)) return res.status(401).json({ error: "Giriş yapmanız gerekiyor" });
    const customerId = Number(req.body?.customerId);
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    if (!Number.isSafeInteger(customerId) || customerId <= 0) return res.status(400).json({ error: "Test alacak müşteri hesabını seçin" });
    try {
      await ensureB2BStockAlertTables();
      const target = (await pool.query(TEST_TARGETS)).rows.find(row => Number(row.id) === customerId);
      if (!target) return res.status(409).json({ error: "Bu hesapta Çalışkan B2B uygulamasında bildirimi açık bir telefon yok" });
      const result = await sendPushToUsers([customerId], {
        title: "[TEST] " + STOCK_ALERT_TITLE, body: stockAlertBody("Örnek Ürün"), data: { type: "stock_alert_test" },
      });
      if (!result.sent) return res.status(502).json({ error: "Test bildirimi gönderilemedi. Bildirim servisi kabul etmedi." });
      return res.json({ ok: true, customer: target.customer, devices: result.tokenCount, accepted: result.sent });
    } catch (error) {
      console.error("Stock alert test push failed", error);
      return res.status(500).json({ error: "Test bildirimi gönderilemedi" });
    }
  });
}
