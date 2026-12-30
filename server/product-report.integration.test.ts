import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { CART_EVENT_SCHEMA_SQL, loadProductActivity, parseReportRange } from "./product-report";
import { buildProductReport, orderBucket } from "../shared/product-report";

const TABLES = `
CREATE TABLE users(id INTEGER PRIMARY KEY);
CREATE TABLE b2b_customer_carts(user_id INTEGER PRIMARY KEY,web_items JSONB NOT NULL DEFAULT '[]',mobile_items JSONB NOT NULL DEFAULT '[]',marketplace_items JSONB NOT NULL DEFAULT '[]');
CREATE TABLE b2b_products(id BIGINT PRIMARY KEY,sku TEXT,name TEXT,is_active BOOLEAN,stock INTEGER);
CREATE TABLE b2b_orders(id BIGINT PRIMARY KEY,order_number TEXT,user_id INTEGER,status TEXT,payment_method TEXT,payment_status TEXT,total_amount NUMERIC,items JSONB,cancel_requested_at TIMESTAMPTZ,created_at TIMESTAMPTZ);
CREATE TABLE b2b_returns(id SERIAL,user_id INTEGER,order_number TEXT,status TEXT,created_at TIMESTAMPTZ);
CREATE TABLE analytics_events(visitor_id TEXT,event_type TEXT,event_value TEXT,product_id TEXT,created_at TIMESTAMPTZ);
CREATE TABLE b2b_customer_usage_events(user_id INTEGER,platform TEXT,event_type TEXT,product_id TEXT,product_name TEXT,duration_seconds INTEGER,created_at TIMESTAMPTZ);
CREATE TABLE dukkan_stores(id BIGINT PRIMARY KEY,name TEXT);
CREATE TABLE dukkan_products(id BIGINT PRIMARY KEY,store_id BIGINT,b2b_product_id TEXT,sku TEXT,name TEXT,unit TEXT,stock NUMERIC,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
CREATE TABLE dukkan_invoices(id BIGINT PRIMARY KEY,store_id BIGINT,kind TEXT,status TEXT,issued_at DATE,b2b_order_id TEXT);
CREATE TABLE dukkan_invoice_lines(invoice_id BIGINT,product_id BIGINT,quantity NUMERIC,line_total NUMERIC);
`;

async function setup() {
  const db = new PGlite();
  await db.exec(TABLES);
  await db.exec(CART_EVENT_SCHEMA_SQL);
  await db.exec(CART_EVENT_SCHEMA_SQL); // tekrar kurulum güvenli olmalı
  await db.exec("INSERT INTO users VALUES(1),(2)");
  return db;
}
const line = (productId: string, quantity: number) => JSON.stringify([{ productId, quantity }]);
const count = async (db: PGlite) => (await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM b2b_cart_events")).rows[0].n;

test("cart trigger counts new additions once per customer, product and day", async () => {
  const db = await setup();
  await db.query("INSERT INTO b2b_customer_carts(user_id,web_items) VALUES(1,$1::jsonb)", [line("10", 2)]);
  assert.equal(await count(db), 1);
  await db.query("UPDATE b2b_customer_carts SET web_items=$1::jsonb WHERE user_id=1", [line("10", 5)]);
  await db.query("UPDATE b2b_customer_carts SET web_items='[]' WHERE user_id=1");
  await db.query("UPDATE b2b_customer_carts SET web_items=$1::jsonb WHERE user_id=1", [line("10", 1)]);
  assert.equal(await count(db), 1);
  assert.equal(Number((await db.query<{ boxes: string }>("SELECT boxes FROM b2b_cart_events")).rows[0].boxes), 5);
  await db.query("UPDATE b2b_customer_carts SET mobile_items=$1::jsonb WHERE user_id=1", [line("11", 1)]);
  assert.equal(await count(db), 2);
  // Kayıt tablosu bozulsa bile sepet kaydı başarılı olmalı.
  await db.exec("ALTER TABLE b2b_cart_events RENAME TO broken");
  await db.query("UPDATE b2b_customer_carts SET web_items=$1::jsonb WHERE user_id=1", [line("12", 1)]);
  assert.equal((await db.query("SELECT 1 FROM b2b_customer_carts WHERE web_items->0->>'productId'='12'")).rows.length, 1);
});

test("report combines views, carts, order states, returns and store invoices", async () => {
  const db = await setup();
  const items = JSON.stringify([{ productId: "10", quantity: 1, unitsPerBox: 6, totalUnits: 6, total: 600, name: "Kablo" }]);
  await db.exec(`
    INSERT INTO b2b_products VALUES(10,'KB','Kablo',true,40),(11,'AD','Adaptör',true,5);
    INSERT INTO dukkan_stores VALUES(1,'ÇALIŞKAN GROUP');
    INSERT INTO dukkan_products VALUES(100,1,'10','KB','Kablo (mağaza)','adet',25,NULL,NULL),(101,1,NULL,'X','Mağaza ürünü','adet',3,NULL,NULL);
    INSERT INTO analytics_events VALUES('v1','product_view','Kablo','10','2026-12-10T10:00:00Z'),('v1','product_view','Kablo','10','2026-12-10T11:00:00Z'),
      ('v2','product_view','Kablo','10','2026-11-01T10:00:00Z');
    INSERT INTO b2b_customer_usage_events VALUES(1,'mobile','product_view','10','Kablo',0,'2026-12-31T20:30:00Z'),(1,'mobile','product_view','10','Kablo',0,'2026-12-31T21:30:00Z'),(1,'web','product_view','10','Kablo',0,'2026-12-10T10:00:00Z');
    INSERT INTO dukkan_invoices VALUES(1,1,'sale','posted','2026-12-05',NULL),(2,1,'sale','posted','2026-12-05','900'),(3,1,'sale_return','posted','2026-12-06',NULL),(4,1,'sale','void','2026-12-07',NULL);
    INSERT INTO dukkan_invoice_lines VALUES(1,100,4,400),(2,100,6,600),(3,100,1,100),(4,100,9,900),(1,101,2,50);
    INSERT INTO b2b_returns(user_id,order_number,status,created_at) VALUES(1,'CLK-1','approved','2026-12-12T10:00:00Z');
  `);
  const add = (id: number, number: string, status: string, method: string, payment: string, amount: number) =>
    db.query("INSERT INTO b2b_orders VALUES($1,$2,1,$3,$4,$5,$6,$7::jsonb,NULL,'2026-12-11T10:00:00Z')", [id, number, status, method, payment, amount, items]);
  await add(900, "CLK-1", "paid", "bank_transfer", "bank_confirmed", 576);
  await add(901, "CLK-2", "awaiting_bank_transfer", "bank_transfer", "pending", 576);
  await add(902, "CLK-3", "payment_pending", "card", "initializing", 600);
  await add(903, "CLK-4", "cancelled", "bank_transfer", "bank_confirmed", 576);
  await add(904, "TEST-5", "paid", "card", "success", 600);

  const { activity, visitors, stores } = await loadProductActivity(db, "2026-12-01", "2026-12-31", null);
  const report = buildProductReport(activity);
  const cable = report.products.find(p => p.key === "10")!;
  assert.equal(cable.views, 3); // İstanbul 31 Aralık 23:30 dahil, 1 Ocak 00:30 ve kasım kaydı hariç
  assert.equal(cable.webViews, 2);
  assert.equal(cable.mobileViews, 1);
  assert.equal(cable.soldUnits, 6);
  assert.equal(cable.revenue, 576);
  assert.equal(cable.pendingUnits, 6);
  assert.equal(cable.failedOrders, 1);
  assert.equal(cable.cancelledOrders, 1);
  assert.equal(cable.returnApproved, 1);
  assert.equal(cable.storeSoldQty, 4);
  assert.equal(cable.storeRevenue, 300);
  assert.equal(cable.storeReturnQty, 1);
  assert.equal(cable.stock, 25);
  assert.equal(report.products.find(p => p.key === "d-101")!.storeSoldQty, 2);
  assert.equal(report.orderSummary.paid.count, 1);
  assert.equal(visitors, 2);
  assert.equal(stores.length, 1);
  assert.ok(activity.inCart.length === 0);
});

test("order states and date range validation", () => {
  assert.equal(orderBucket({ id: "1", status: "paid_stock_review", payment_method: "card", payment_status: "SUCCESS" }), "paid");
  assert.equal(orderBucket({ id: "1", status: "payment_failed", payment_method: "card", payment_status: "failed" }), "failed");
  assert.equal(orderBucket({ id: "1", status: "awaiting_bank_confirmation", payment_method: "bank_transfer", payment_status: "customer_reported_paid" }), "pending");
  assert.deepEqual(parseReportRange("2026-12-01", "2026-12-29"), { from: "2026-12-01", to: "2026-12-29" });
  assert.equal(parseReportRange("2026-12-30", "2026-12-29"), null);
  assert.equal(parseReportRange("2026-02-31", "2026-12-29"), null);
  assert.equal(parseReportRange("", undefined), null);
});

test("web views are still reported before the mobile usage table exists", async () => {
  const db = await setup();
  await db.exec("DROP TABLE b2b_customer_usage_events; INSERT INTO analytics_events VALUES('v1','product_view','Kablo','10','2026-12-10T10:00:00Z')");
  const { activity, visitors } = await loadProductActivity(db, "2026-12-01", "2026-12-31", null);
  assert.equal(visitors, 1);
  assert.deepEqual(activity.daily, [{ day: "2026-12-10", views: 1, cartAdds: 0 }]);
});
