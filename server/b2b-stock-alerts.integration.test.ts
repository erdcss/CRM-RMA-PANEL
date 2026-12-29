import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// Needs a throwaway PostgreSQL: TEST_DATABASE_URL=postgres://… npx tsx --test server/b2b-stock-alerts.integration.test.ts
const url = process.env.TEST_DATABASE_URL;
if (url && !/@(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error("Only a local test database is allowed");
if (url) process.env.DATABASE_URL = url;
process.env.B2B_BACKGROUND_WORKERS_ENABLED = "false";

const CV026L = "b6abc3b2f81d016db13207d81954f7fa"; // text key, as in the live catalogue
let server: Server, base = "", pool: any, runCheck: () => Promise<number>, receipts: () => Promise<void>;
let sent: any[] = [], answer: (message: any) => any, httpDown = false, receiptAnswer: Record<string, any> = {};
const realFetch = globalThis.fetch;

const api = async (method: string, path: string, user: number, body?: unknown) => {
  const response = await realFetch(base + path, {
    method, headers: { "x-test-user": String(user), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() as any };
};
const alertsOf = async (user: number) => (await pool.query("SELECT * FROM b2b_stock_alert_subscriptions WHERE user_id=$1 ORDER BY id", [user])).rows;
const deliveries = async () => (await pool.query("SELECT * FROM b2b_stock_alert_deliveries ORDER BY id")).rows;
const setStock = (id: string, stock: number) => pool.query("UPDATE b2b_products SET stock=$2 WHERE id=$1", [id, stock]);

before(async () => {
  if (!url) return;
  ({ pool } = await import("./db") as any);
  await pool.query(`
    DROP SCHEMA public CASCADE; CREATE SCHEMA public;
    CREATE TABLE users(id SERIAL PRIMARY KEY,username TEXT,email TEXT,company_name TEXT,role TEXT,is_active INTEGER DEFAULT 1);
    CREATE TABLE b2b_products(id TEXT PRIMARY KEY,sku TEXT,name TEXT NOT NULL,barcode TEXT,stock INTEGER NOT NULL DEFAULT 0,
      min_order_qty INTEGER DEFAULT 1,units_per_box INTEGER DEFAULT 1,is_active BOOLEAN DEFAULT TRUE);
    CREATE TABLE mp_suppliers(id BIGSERIAL PRIMARY KEY,status TEXT,is_holiday BOOLEAN DEFAULT FALSE,is_admin_paused BOOLEAN DEFAULT FALSE);
    CREATE TABLE mp_products(id BIGSERIAL PRIMARY KEY,supplier_id BIGINT,stock INTEGER,is_enabled BOOLEAN DEFAULT TRUE);
    CREATE TABLE mp_product_versions(product_id BIGINT,is_live BOOLEAN,status TEXT,content JSONB);
    INSERT INTO users(username,email,company_name,role) VALUES
      ('a','a@example.test','Test Firma A','b2b_customer'),('b','b@example.test','Test Firma B','b2b_customer'),
      ('s','s@example.test',NULL,'super_admin'),('m','m@example.test',NULL,'admin');
    INSERT INTO b2b_products(id,sku,name,barcode,units_per_box,min_order_qty) VALUES
      ('${CV026L}','CV-026L','RUBENİS BAYAN ŞEMSİYE',NULL,12,2),('7','OLD-7','Eski Sayısal Kimlik','869',1,1);
    INSERT INTO mp_suppliers(status) VALUES('approved');
    INSERT INTO mp_products(supplier_id,stock) VALUES(1,0);
    INSERT INTO mp_product_versions VALUES(1,TRUE,'approved','{"name":"Tedarikçi Ürünü","sku":"T-1","unitsPerBox":"6","minBoxes":"1"}');`);
  const alerts = await import("./b2b-stock-alerts");
  const { registerB2BStockAlertAdmin } = await import("./b2b-stock-alert-admin");
  const { registerB2BFavoriteRoutes } = await import("./b2b-favorites");
  receipts = (await import("./b2b-stock-alert-push")).checkStockAlertReceipts;
  runCheck = alerts.runB2BStockAlertCheck;
  await alerts.ensureB2BStockAlertTables();
  await pool.query(`INSERT INTO mobile_push_tokens(user_id,app,expo_token,active,session_active) VALUES
    (1,'b2b','ExponentPushToken[a1]',TRUE,TRUE),(1,'b2b','ExponentPushToken[a2]',TRUE,TRUE),(1,'b2b','ExponentPushToken[aOut]',TRUE,FALSE),
    (3,'business','ExponentPushToken[admin]',TRUE,TRUE)`);
  globalThis.fetch = (async (input: any, init: any) => {
    const target = String(input);
    if (!target.startsWith("https://exp.host/")) return realFetch(input, init);
    if (httpDown) return new Response("down", { status: 503 });
    const body = JSON.parse(init.body);
    if (target.endsWith("getReceipts")) return Response.json({ data: receiptAnswer });
    sent.push(...body);
    return Response.json({ data: body.map(answer) });
  }) as typeof fetch;
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  const role = (...roles: string[]) => async (req: any, res: any, next: any) => {
    const user = (await pool.query("SELECT * FROM users WHERE id=$1", [Number(req.headers["x-test-user"]) || 0])).rows[0];
    if (!user || !roles.includes(user.role)) return res.status(403).json({ error: "yetki" });
    res.locals.b2bUser = user; next();
  };
  alerts.registerB2BStockAlertRoutes(app, role("b2b_customer"));
  registerB2BStockAlertAdmin(app, role("admin", "super_admin"), role("super_admin"), (req: any) => Number(req.headers["x-test-user"]));
  registerB2BFavoriteRoutes(app, role("b2b_customer"));
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  answer = message => ({ status: "ok", id: "ticket-" + message.to });
});
after(async () => { globalThis.fetch = realFetch; server?.close(); await pool?.end(); });

const options = { skip: !url && "TEST_DATABASE_URL is not set" };

test("a product with a text id and no barcode can be requested once, cancelled and requested again", options, async () => {
  const path = "/api/b2b/stock-alerts/b2b/" + CV026L;
  assert.deepEqual((await api("GET", path, 1)).body, { subscribed: false, status: "none" });
  assert.equal((await api("POST", path, 1)).status, 200);
  assert.equal((await api("POST", path, 1)).status, 200);
  assert.equal((await alertsOf(1)).length, 1);
  assert.equal((await alertsOf(1))[0].cycle, 1);
  assert.deepEqual((await api("GET", "/api/b2b/stock-alerts", 1)).body.map((x: any) => x.id), [CV026L]);
  assert.deepEqual((await api("GET", "/api/b2b/stock-alerts", 2)).body, []);
  assert.equal((await api("DELETE", path, 2)).body.subscribed, false);
  assert.equal((await alertsOf(1))[0].status, "active", "another customer cannot cancel it");
  assert.equal((await api("DELETE", path, 1)).body.status, "cancelled");
  await setStock(CV026L, 100); await runCheck();
  assert.equal(sent.length, 0, "a cancelled request sends nothing");
  assert.equal((await api("POST", path, 1)).status, 409, "available products are ordered, not requested");
  await setStock(CV026L, 0);
  await api("POST", path, 1);
  assert.equal((await alertsOf(1))[0].cycle, 2);
  assert.equal((await api("POST", "/api/b2b/stock-alerts/b2b/a%20b", 1)).status, 400);
  assert.equal((await api("POST", "/api/b2b/stock-alerts/b2b/yok", 1)).status, 404);
  assert.equal((await api("POST", "/api/b2b/stock-alerts/b2b/7", 1)).status, 200, "numeric ids keep working");
  await api("DELETE", "/api/b2b/stock-alerts/b2b/7", 1);
});

test("the message goes out once, only when the minimum order is in stock", options, async () => {
  await setStock(CV026L, 23); await runCheck();
  assert.equal(sent.length, 0, "23 pieces are less than 2 boxes of 12");
  await setStock(CV026L, 24);
  await Promise.all([runCheck(), runCheck()]); await runCheck(); await runCheck();
  assert.deepEqual(sent.map(m => m.to).sort(), ["ExponentPushToken[a1]", "ExponentPushToken[a2]"], "signed-out device is left alone");
  assert.equal(sent[0].title, "Beklediğiniz ürün stoklarımızda!");
  assert.equal(sent[0].body, "RUBENİS BAYAN ŞEMSİYE yeniden stoklarımızda. Hemen sipariş verebilirsiniz.");
  assert.equal(sent[0].data.targetPath, "/urun/" + CV026L);
  const inbox = await pool.query("SELECT * FROM b2b_notifications WHERE user_id=1");
  assert.equal(inbox.rows.length, 1);
  await setStock(CV026L, 0); await runCheck(); await setStock(CV026L, 500); await runCheck();
  assert.equal(sent.length, 2, "a new stock entry needs a new request");
});

test("without push permission the inbox message is still saved; supplier products work too", options, async () => {
  assert.equal((await api("POST", "/api/b2b/stock-alerts/marketplace/1", 2)).status, 200);
  await pool.query("UPDATE mp_products SET stock=6"); await runCheck();
  const inbox = await pool.query("SELECT target_path FROM b2b_notifications WHERE user_id=2");
  assert.deepEqual(inbox.rows, [{ target_path: "/urun/mp-1" }]);
  assert.equal(sent.length, 2);
});

test("failures are retried per device and never recorded as sent; dead tokens are switched off", options, async () => {
  sent = [];
  await setStock(CV026L, 0); await api("POST", "/api/b2b/stock-alerts/b2b/" + CV026L, 1);
  httpDown = true; await setStock(CV026L, 24); await runCheck();
  let rows = (await deliveries()).slice(-2);
  assert.deepEqual(rows.map((r: any) => [r.status, r.attempts]), [["pending", 1], ["pending", 1]]);
  await runCheck();
  assert.equal((await deliveries()).slice(-1)[0].attempts, 1, "waits before retrying");
  httpDown = false;
  answer = m => m.to.includes("a2") ? { status: "error", message: "x", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: "t9" };
  await pool.query("UPDATE b2b_stock_alert_deliveries SET next_attempt_at=NOW()"); await runCheck();
  rows = (await deliveries()).slice(-2);
  assert.deepEqual(rows.map((r: any) => r.status), ["accepted", "failed"]);
  assert.equal((await pool.query("SELECT active FROM mobile_push_tokens WHERE expo_token='ExponentPushToken[a2]'")).rows[0].active, false);
  await pool.query("UPDATE b2b_stock_alert_deliveries SET next_attempt_at=NOW()"); await runCheck();
  assert.equal(sent.length, 2, "an accepted device is not messaged again");
  await pool.query("UPDATE b2b_stock_alert_deliveries SET accepted_at=NOW()-INTERVAL '20 minutes',updated_at=NOW()-INTERVAL '20 minutes'");
  receiptAnswer = { t9: { status: "ok" } }; await receipts();
  assert.equal((await deliveries()).slice(-2)[0].status, "delivered");
});

test("gives up after five attempts and says so", options, async () => {
  await setStock(CV026L, 0); await api("POST", "/api/b2b/stock-alerts/b2b/" + CV026L, 1);
  httpDown = true; await setStock(CV026L, 24);
  for (let i = 0; i < 7; i++) { await runCheck(); await pool.query("UPDATE b2b_stock_alert_deliveries SET next_attempt_at=NOW()"); }
  httpDown = false;
  const last = (await deliveries()).slice(-1)[0];
  assert.deepEqual([last.status, last.attempts, last.accepted_at], ["failed", 5, null]);
});

test("bulk stock updates notify every waiting customer once", options, async () => {
  sent = []; answer = m => ({ status: "ok", id: "b" + m.to });
  await pool.query("INSERT INTO b2b_products(id,sku,name) SELECT md5(n::text),'B-'||n,'Toplu '||n FROM generate_series(1,120) n");
  await pool.query("INSERT INTO b2b_stock_alert_subscriptions(user_id,product_kind,product_id) SELECT 1,'b2b',md5(n::text) FROM generate_series(1,120) n");
  await pool.query("UPDATE b2b_products SET stock=10 WHERE sku LIKE 'B-%'");
  for (let i = 0; i < 4; i++) await runCheck();
  assert.equal(sent.length, 120); assert.equal(new Set(sent.map(m => m.body)).size, 120);
});

test("admin report filters, ranks demand and the test push reaches only the picked customer's B2B app", options, async () => {
  await setStock(CV026L, 0); await pool.query("UPDATE mp_products SET stock=0");
  for (const user of [1, 2]) await api("POST", "/api/b2b/stock-alerts/b2b/" + CV026L, user);
  await api("POST", "/api/b2b/stock-alerts/marketplace/1", 1);
  const report = (await api("GET", "/api/admin/b2b-stock-alerts", 4)).body;
  assert.deepEqual([report.summary.waiting, report.summary.products], [3, 2]);
  assert.deepEqual(report.products.map((p: any) => [p.sku, p.waiting]), [["CV-026L", 2], ["T-1", 1]]);
  assert.ok(report.waiting.some((w: any) => w.customer === "Test Firma B"));
  assert.ok(report.failed.length >= 2 && report.sent.length > 100);
  const filtered = (await api("GET", "/api/admin/b2b-stock-alerts?q=cv-026&from=2020-01-01&to=2020-01-02", 4)).body;
  assert.equal(filtered.waiting.length, 0);
  assert.equal((await api("GET", "/api/admin/b2b-stock-alerts?q=cv-026", 4)).body.waiting.length, 2);
  assert.equal((await api("GET", "/api/admin/b2b-stock-alerts", 1)).status, 403);
  sent = [];
  assert.equal((await api("POST", "/api/admin/b2b-stock-alerts/test", 4, { customerId: 1 })).status, 403);
  assert.equal((await api("GET", "/api/admin/b2b-stock-alerts/test-targets", 4)).status, 403);
  assert.ok((await api("GET", "/api/admin/b2b-stock-alerts/test-targets", 3)).body.some((t: any) => t.id === 1));
  assert.equal((await api("POST", "/api/admin/b2b-stock-alerts/test", 3)).status, 400);
  assert.equal((await api("POST", "/api/admin/b2b-stock-alerts/test", 3, { customerId: 3 })).status, 409);
  assert.deepEqual(sent, []);
  assert.equal((await api("POST", "/api/admin/b2b-stock-alerts/test", 3, { customerId: 1 })).status, 200);
  assert.ok(sent.length > 0 && sent.every(m => /^ExponentPushToken\[a\d\]$/.test(m.to)));
});

test("favourites belong to one customer", options, async () => {
  assert.equal((await api("PUT", "/api/b2b/favorites/b2b/" + CV026L, 1)).status, 200);
  await api("PUT", "/api/b2b/favorites/b2b/" + CV026L, 1);
  assert.deepEqual((await api("GET", "/api/b2b/favorites", 1)).body, [{ kind: "b2b", id: CV026L }]);
  assert.deepEqual((await api("GET", "/api/b2b/favorites", 2)).body, []);
  await api("DELETE", "/api/b2b/favorites/b2b/" + CV026L, 1);
  assert.deepEqual((await api("GET", "/api/b2b/favorites", 1)).body, []);
});
