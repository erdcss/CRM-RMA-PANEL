import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import {ensurePrivateProductSchema} from "./b2b-private-products";
import { ensureB2BNotificationTables } from "./b2b-notification-center";
import { ensureMobilePushTable } from "./push-notifications";
import { deliverStockAlertPushes, checkStockAlertReceipts } from "./b2b-stock-alert-push";

/**
 * One-shot back-in-stock requests, bound to the currently authenticated customer.
 * A single central worker watches BOTH company and approved supplier stock.
 * Queue claims use SKIP LOCKED because the API may run in several Railway replicas.
 */
export type ProductKind = "b2b" | "marketplace";

// Same rule as the mobile product card: orderable when at least the minimum
// number of boxes is in stock, or when the product accepts back-orders.
const B2B_AVAILABLE = "(b.allow_backorder IS TRUE OR GREATEST(0,b.stock) >= GREATEST(1,COALESCE(b.units_per_box,1))*GREATEST(1,COALESCE(b.min_order_qty,1)))";
const SAFE_UNITS = "(CASE WHEN (v.content->>'unitsPerBox') ~ '^[0-9]{1,6}$' THEN GREATEST(1,(v.content->>'unitsPerBox')::integer) ELSE 1 END)";
const SAFE_MIN_BOXES = "(CASE WHEN (v.content->>'minBoxes') ~ '^[0-9]{1,6}$' THEN GREATEST(1,(v.content->>'minBoxes')::integer) ELSE 1 END)";
let schemaReady: Promise<void> | null = null;

export function ensureB2BStockAlertTables(): Promise<void> {
  if (!pool) return Promise.reject(new Error("Veritabanı bağlantısı yok"));
  if (!schemaReady) {
    schemaReady = (async () => {
      await ensureMobilePushTable();
      await ensureB2BNotificationTables();
      // Additive only: existing requests and notifications stay untouched.
      await pool!.query(`
        CREATE TABLE IF NOT EXISTS b2b_stock_alert_subscriptions (
          id BIGSERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          product_kind TEXT NOT NULL CHECK(product_kind IN ('b2b','marketplace')),
          product_id TEXT NOT NULL CHECK(length(product_id) BETWEEN 1 AND 80),
          status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','processing','notified','cancelled')),
          cycle INTEGER NOT NULL DEFAULT 1,
          claimed_at TIMESTAMPTZ, notified_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE(user_id,product_kind,product_id));
        CREATE INDEX IF NOT EXISTS b2b_stock_alerts_pending_idx
          ON b2b_stock_alert_subscriptions(status,created_at);
        ALTER TABLE b2b_stock_alert_subscriptions ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ;
        ALTER TABLE b2b_stock_alert_subscriptions ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
        CREATE INDEX IF NOT EXISTS b2b_stock_alerts_product_idx
          ON b2b_stock_alert_subscriptions(product_kind,product_id,status);
        CREATE TABLE IF NOT EXISTS b2b_stock_alert_deliveries (
          id BIGSERIAL PRIMARY KEY,
          subscription_id BIGINT NOT NULL REFERENCES b2b_stock_alert_subscriptions(id) ON DELETE CASCADE,
          cycle INTEGER NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          notification_id BIGINT NOT NULL REFERENCES b2b_notifications(id) ON DELETE CASCADE,
          expo_token TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK(status IN ('pending','sending','accepted','delivered','failed')),
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          claimed_at TIMESTAMPTZ,
          ticket_id TEXT,
          last_error TEXT,
          accepted_at TIMESTAMPTZ,
          delivered_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE(subscription_id,cycle,expo_token));
        CREATE INDEX IF NOT EXISTS b2b_stock_alert_deliveries_queue_idx
          ON b2b_stock_alert_deliveries(next_attempt_at) WHERE status IN ('pending','sending');
        CREATE INDEX IF NOT EXISTS b2b_stock_alert_deliveries_receipt_idx
          ON b2b_stock_alert_deliveries(accepted_at) WHERE status='accepted';
        CREATE INDEX IF NOT EXISTS b2b_stock_alert_deliveries_notice_idx
          ON b2b_stock_alert_deliveries(notification_id);
      `);
    })().catch(error => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

/**
 * b2b_products.id is a serial number on new installations but a 32 character
 * text key in the live database; both are valid. Supplier ids are always numeric.
 */
export function parseStockAlertProduct(kindValue: unknown, idValue: unknown): { kind: ProductKind; id: string } | null {
  const id = String(idValue ?? "").trim();
  if (kindValue === "b2b") return /^[A-Za-z0-9_-]{1,80}$/.test(id) ? { kind: "b2b", id } : null;
  if (kindValue === "marketplace") return /^[1-9][0-9]{0,17}$/.test(id) ? { kind: "marketplace", id } : null;
  return null;
}

async function findProduct(kind: ProductKind, id: string, viewerId:number): Promise<{name:string;available:boolean} | null> {
  if (!pool) return null;
  if (kind === "b2b") {
    await ensurePrivateProductSchema();
    const result = await pool.query(
      "SELECT b.name, " + B2B_AVAILABLE + " AS available FROM b2b_products b WHERE b.id::text=$1 AND b.is_active IS DISTINCT FROM FALSE AND (b.assigned_customer_id IS NULL OR b.assigned_customer_id=$2) LIMIT 1",
      [id,viewerId]
    );
    return result.rows[0] ? { name:String(result.rows[0].name || "Ürün"), available:result.rows[0].available===true } : null;
  }
  const result = await pool.query(
    "SELECT COALESCE(v.content->>'name','Ürün') AS name, (m.stock >= " + SAFE_UNITS + " * " + SAFE_MIN_BOXES + ") AS available " +
    "FROM mp_products m JOIN mp_suppliers s ON s.id=m.supplier_id AND s.status='approved' AND s.is_holiday=FALSE AND s.is_admin_paused=FALSE " +
    "JOIN mp_product_versions v ON v.product_id=m.id AND v.is_live=TRUE AND v.status='approved' " +
    "WHERE m.id::text=$1 AND m.is_enabled=TRUE LIMIT 1",
    [id]
  );
  return result.rows[0] ? {name:String(result.rows[0].name || "Ürün"),available:result.rows[0].available===true} : null;
}

const claimQuery = [
  "WITH candidates AS (",
  "SELECT a.id FROM b2b_stock_alert_subscriptions a",
  "JOIN users u ON u.id=a.user_id AND u.role='b2b_customer' AND u.is_active=1",
  "WHERE (a.status='active' OR (a.status='processing' AND a.claimed_at < NOW()-INTERVAL '5 minutes'))",
  "AND ((a.product_kind='b2b' AND EXISTS(",
  "SELECT 1 FROM b2b_products b WHERE b.id::text=a.product_id",
  "AND b.is_active IS DISTINCT FROM FALSE AND (b.assigned_customer_id IS NULL OR b.assigned_customer_id=a.user_id)",
  "AND " + B2B_AVAILABLE,
  ")) OR (a.product_kind='marketplace' AND EXISTS(",
  "SELECT 1 FROM mp_products m",
  "JOIN mp_suppliers s ON s.id=m.supplier_id AND s.status='approved' AND s.is_holiday=FALSE AND s.is_admin_paused=FALSE",
  "JOIN mp_product_versions v ON v.product_id=m.id AND v.is_live=TRUE AND v.status='approved'",
  "WHERE m.id::text=a.product_id AND m.is_enabled=TRUE AND m.stock >= ",
  SAFE_UNITS + " * " + SAFE_MIN_BOXES,
  "))) ORDER BY a.created_at LIMIT 100 FOR UPDATE OF a SKIP LOCKED",
  ") UPDATE b2b_stock_alert_subscriptions AS a",
  "SET status='processing',claimed_at=NOW(),updated_at=NOW() FROM candidates c",
  "WHERE a.id=c.id RETURNING a.id,a.user_id,a.product_kind,a.product_id,a.cycle"
].join(" ");

// One statement, so the request is closed, the inbox message saved and the
// device pushes queued together or not at all. A cancelled or already handled
// request matches no row, which also keeps parallel workers from duplicating it.
const completeQuery = `
  WITH done AS (
    UPDATE b2b_stock_alert_subscriptions
    SET status='notified',notified_at=NOW(),claimed_at=NULL,updated_at=NOW()
    WHERE id=$1 AND cycle=$2 AND status='processing'
    RETURNING id,cycle,user_id
  ), notice AS (
    INSERT INTO b2b_notifications(user_id,title,body,source,event_key,dedupe_key,target_path)
    SELECT user_id,$3,$4,'automatic','stock_replenished',$5,$6 FROM done
    ON CONFLICT(user_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING id,user_id
  )
  INSERT INTO b2b_stock_alert_deliveries(subscription_id,cycle,user_id,notification_id,expo_token)
  SELECT done.id,done.cycle,done.user_id,notice.id,t.expo_token
  FROM done JOIN notice ON notice.user_id=done.user_id
  JOIN mobile_push_tokens t ON t.user_id=done.user_id AND t.app='b2b' AND t.active=TRUE AND t.session_active=TRUE
  ON CONFLICT DO NOTHING`;

export const STOCK_ALERT_TITLE = "Beklediğiniz ürün stoklarımızda!";
export function stockAlertBody(productName: string) {
  return productName.slice(0,180) + " yeniden stoklarımızda. Hemen sipariş verebilirsiniz.";
}

let running = false;
let timer: ReturnType<typeof setInterval> | null = null;

export async function runB2BStockAlertCheck(): Promise<number> {
  if (!pool || running) return 0;
  running = true;
  try {
    await ensureB2BStockAlertTables();
    await ensurePrivateProductSchema();
    const claims = await pool.query(claimQuery);
    for (const item of claims.rows) {
      try {
        const product = await findProduct(item.product_kind as ProductKind,String(item.product_id),Number(item.user_id));
        // The product can disappear/become unavailable between claim and send.
        if (!product?.available) {
          await releaseClaim(item);
          continue;
        }
        const path = "/urun/" + (item.product_kind === "marketplace" ? "mp-" : "") + String(item.product_id);
        await pool.query(completeQuery,[
          item.id,item.cycle,STOCK_ALERT_TITLE,stockAlertBody(product.name),
          "restock:" + String(item.id) + ":" + String(item.cycle),path,
        ]);
      } catch(error) {
        console.error("B2B stock alert notification failed", {subscriptionId:item.id,error});
        await releaseClaim(item).catch(() => undefined);
      }
    }
    await deliverStockAlertPushes(async row => {
      const ref = parseStockAlertProduct(row.product_kind,row.product_id);
      return Boolean(ref && (await findProduct(ref.kind,ref.id,row.user_id))?.available);
    });
    await checkStockAlertReceipts();
    return claims.rows.length;
  } finally {
    running = false;
  }
}

function releaseClaim(item: {id:unknown;cycle:unknown}) {
  return pool!.query(
    "UPDATE b2b_stock_alert_subscriptions SET status='active',claimed_at=NULL,updated_at=NOW() WHERE id=$1 AND cycle=$2 AND status='processing'",
    [item.id,item.cycle]
  );
}

export function startB2BStockAlertWorker() {
  if (timer) return;
  // Stock changes arrive from admin, purchases, Excel/document imports, supplier APIs and
  // the Dükkan bridge. Polling their shared committed DB state covers every source and
  // never slows a stock update down.
  timer = setInterval(() => {
    void runB2BStockAlertCheck().catch(error => console.error("B2B stock alert poll failed",error));
  }, 30_000);
  timer.unref?.();
  console.log("B2B stock alert worker started");
  void runB2BStockAlertCheck().catch(error => console.error("B2B stock alert initial check failed",error));
}

export function registerB2BStockAlertRoutes(app: Express, requireB2B: RequestHandler) {
  // Every query is bound to the signed-in customer; ids of other accounts are never accepted.
  app.get("/api/b2b/stock-alerts",requireB2B,async(_req,res)=>{
    try {
      await ensureB2BStockAlertTables();
      const user=(res.locals as any).b2bUser;
      const result=await pool!.query(
        "SELECT product_kind AS kind,product_id AS id,COALESCE(requested_at,created_at) AS requested_at FROM b2b_stock_alert_subscriptions " +
        "WHERE user_id=$1 AND status IN ('active','processing') ORDER BY created_at DESC LIMIT 2000",
        [user.id]
      );
      res.setHeader("Cache-Control","private, no-store");
      return res.json(result.rows);
    }catch(error) {
      console.error("Stock subscription list failed",error);
      return res.status(503).json({error:"Stok bildirimleriniz alınamadı"});
    }
  });
  app.get("/api/b2b/stock-alerts/:kind/:id",requireB2B,async(req,res)=>{
    const ref=parseStockAlertProduct(req.params.kind,req.params.id);
    if(!ref)return res.status(400).json({error:"Ürün bilgisi geçersiz"});
    try {
      await ensureB2BStockAlertTables();
      const user=(res.locals as any).b2bUser;
      const result=await pool!.query(
        "SELECT status,cycle FROM b2b_stock_alert_subscriptions WHERE user_id=$1 AND product_kind=$2 AND product_id=$3",
        [user.id,ref.kind,ref.id]
      );
      res.setHeader("Cache-Control","private, no-store");
      return res.json({subscribed:["active","processing"].includes(String(result.rows[0]?.status)),status:result.rows[0]?.status || "none"});
    }catch(error) {
      console.error("Stock subscription lookup failed",error);
      return res.status(503).json({error:"Stok bildirimi kontrol edilemedi"});
    }
  });
  app.post("/api/b2b/stock-alerts/:kind/:id",requireB2B,async(req,res)=>{
    const ref=parseStockAlertProduct(req.params.kind,req.params.id);
    if(!ref)return res.status(400).json({error:"Ürün bilgisi geçersiz"});
    try{
      await ensureB2BStockAlertTables();
      const user=(res.locals as any).b2bUser;
      const product=await findProduct(ref.kind,ref.id,Number(user.id));
      if(!product)return res.status(404).json({error:"Ürün bulunamadı veya satışa kapalı"});
      if(product.available)return res.status(409).json({error:"Bu ürün şu anda stokta. Hemen sipariş verebilirsiniz."});
      // One row per customer and product: a repeated request keeps the open one,
      // a request after a notification or cancellation starts a new cycle.
      const result=await pool!.query(
        "INSERT INTO b2b_stock_alert_subscriptions AS s(user_id,product_kind,product_id,requested_at) VALUES($1,$2,$3,NOW()) " +
        "ON CONFLICT(user_id,product_kind,product_id) DO UPDATE SET " +
        "cycle=CASE WHEN s.status IN ('active','processing') THEN s.cycle ELSE s.cycle+1 END, " +
        "requested_at=CASE WHEN s.status IN ('active','processing') THEN s.requested_at ELSE NOW() END, " +
        "status='active',claimed_at=NULL,cancelled_at=NULL,updated_at=NOW() RETURNING status,cycle",
        [user.id,ref.kind,ref.id]
      );
      res.setHeader("Cache-Control","private, no-store");
      return res.json({subscribed:true,status:result.rows[0].status});
    }catch(error){
      console.error("Stock alert subscription failed",error);
      return res.status(503).json({error:"Stok bildirimi kaydedilemedi. Lütfen tekrar deneyin."});
    }
  });
  app.delete("/api/b2b/stock-alerts/:kind/:id",requireB2B,async(req,res)=>{
    const ref=parseStockAlertProduct(req.params.kind,req.params.id);
    if(!ref)return res.status(400).json({error:"Ürün bilgisi geçersiz"});
    try {
      await ensureB2BStockAlertTables();
      const user=(res.locals as any).b2bUser;
      await pool!.query(
        "UPDATE b2b_stock_alert_subscriptions SET status='cancelled',cancelled_at=NOW(),claimed_at=NULL,updated_at=NOW() " +
        "WHERE user_id=$1 AND product_kind=$2 AND product_id=$3 AND status IN ('active','processing')",
        [user.id,ref.kind,ref.id]
      );
      res.setHeader("Cache-Control","private, no-store");
      return res.json({subscribed:false,status:"cancelled"});
    }catch(error){
      console.error("Stock alert unsubscribe failed",error);
      return res.status(503).json({error:"Stok bildirimi iptal edilemedi. Lütfen tekrar deneyin."});
    }
  });
}
