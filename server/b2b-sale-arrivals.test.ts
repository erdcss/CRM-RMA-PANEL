import assert from "node:assert/strict";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {RECENT_SALE_ARRIVALS_SQL} from "./b2b-sale-arrivals";
test("only current posted sale lines with eligible published product links enter the arrival feed",async()=>{
 const db=new PGlite();
 try{
  await db.exec("CREATE TABLE dukkan_invoices(id bigint,store_id bigint,kind text,status text,created_at timestamptz); CREATE TABLE dukkan_invoice_lines(invoice_id bigint,product_id bigint); CREATE TABLE dukkan_products(id bigint,store_id bigint,b2b_product_id text,publish_b2b boolean,deleted_at timestamptz,archived_at timestamptz); CREATE TABLE b2b_products(id bigint,is_active boolean,assigned_customer_id bigint);");
  await db.exec("INSERT INTO b2b_products SELECT n,TRUE,NULL FROM generate_series(1,10)n; UPDATE b2b_products SET is_active=FALSE WHERE id=7; UPDATE b2b_products SET assigned_customer_id=5 WHERE id=8;");
  await db.exec("INSERT INTO dukkan_products SELECT n,1,n::text,TRUE,NULL,NULL FROM generate_series(1,10)n; UPDATE dukkan_products SET publish_b2b=FALSE WHERE id=5; UPDATE dukkan_products SET archived_at=NOW() WHERE id=6; UPDATE dukkan_products SET deleted_at=NOW() WHERE id=9; UPDATE dukkan_products SET store_id=2 WHERE id=10;");
  await db.exec("INSERT INTO dukkan_invoices VALUES(1,1,'sale','posted',NOW()-INTERVAL '3 hours'),(2,1,'sale','posted',NOW()-INTERVAL '1 hour'),(3,1,'sale','posted',NOW()-INTERVAL '25 hours'),(4,1,'purchase','posted',NOW()),(5,1,'sale','cancelled',NOW()),(6,1,'sale_return','posted',NOW());");
  await db.exec("INSERT INTO dukkan_invoice_lines VALUES(1,1),(2,1),(2,1),(3,2),(4,3),(5,4),(2,5),(2,6),(2,7),(2,8),(2,9),(2,10),(6,2);");
  const rows=(await db.query<{product_id:string;arrival_at:Date}>(RECENT_SALE_ARRIVALS_SQL,[Array.from({length:10},(_,i)=>String(i+1))])).rows;
  assert.equal(rows.length,1);
  assert.equal(rows[0].product_id,"1");
  const latest=(await db.query<{created_at:Date}>("SELECT created_at FROM dukkan_invoices WHERE id=2")).rows[0].created_at;
  assert.equal(String(rows[0].arrival_at),String(latest));
  await db.exec("UPDATE dukkan_invoices SET status='cancelled' WHERE id=2;");
  const earlier=(await db.query<{product_id:string;arrival_at:Date}>(RECENT_SALE_ARRIVALS_SQL,[["1"]])).rows;
  assert.equal(earlier.length,1);
  assert.notEqual(String(earlier[0].arrival_at),String(latest));
  await db.exec("DELETE FROM dukkan_invoice_lines WHERE invoice_id=1;");
  assert.equal((await db.query(RECENT_SALE_ARRIVALS_SQL,[["1"]])).rows.length,0);
 }finally{await db.close();}
});
