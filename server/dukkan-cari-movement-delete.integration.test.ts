import assert from "node:assert/strict";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type {PoolClient} from "pg";
import {deleteCariMovement,movementToken,CARI_MOVEMENT_FIELDS,CARI_MOVEMENT_JOINS} from "./dukkan-cari-movement-edit";
import {dukkanTodaySql,dukkanTodayLinesSql,dukkanTodayInvoicesSql,dukkanTodayPaymentsSql} from "./dukkan-today-activity";

const TABLES=`
CREATE TABLE dukkan_parties(id BIGINT PRIMARY KEY,store_id BIGINT,name TEXT);
CREATE TABLE dukkan_banks(id BIGINT PRIMARY KEY,store_id BIGINT,name TEXT);
CREATE TABLE dukkan_products(id BIGINT PRIMARY KEY,store_id BIGINT,name TEXT,sku TEXT,unit TEXT,b2b_product_id TEXT);
CREATE TABLE b2b_orders(id TEXT PRIMARY KEY,order_number TEXT,status TEXT DEFAULT 'paid',payment_method TEXT DEFAULT 'card',payment_status TEXT DEFAULT 'success',total_amount NUMERIC,items JSONB DEFAULT '[{"productId":"P1"}]',billing_details JSONB,customer_email TEXT,fulfillment_status TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE b2b_bank_payment_approvals(order_id TEXT PRIMARY KEY,approved_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE dukkan_invoices(id BIGINT PRIMARY KEY,store_id BIGINT,party_id BIGINT,kind TEXT,invoice_no TEXT,issued_at DATE,status TEXT DEFAULT 'posted',subtotal NUMERIC,tax_total NUMERIC,grand_total NUMERIC,shipping_type TEXT,b2b_order_id TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE dukkan_invoice_lines(id BIGSERIAL PRIMARY KEY,invoice_id BIGINT,product_id BIGINT,quantity NUMERIC,unit_price NUMERIC,tax_rate NUMERIC,line_total NUMERIC);
CREATE TABLE dukkan_payments(id BIGINT PRIMARY KEY,store_id BIGINT,party_id BIGINT,direction TEXT,method TEXT,bank_id BIGINT,amount NUMERIC,note TEXT,paid_on DATE,document_no TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE dukkan_bank_movements(id BIGSERIAL PRIMARY KEY,store_id BIGINT,bank_id BIGINT,amount NUMERIC,type TEXT,note TEXT,payment_id BIGINT,created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE dukkan_instruments(id BIGINT PRIMARY KEY,store_id BIGINT,party_id BIGINT,kind TEXT,direction TEXT,document_no TEXT,amount NUMERIC,issued_on DATE,created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE dukkan_orders(id BIGINT PRIMARY KEY,store_id BIGINT,party_id BIGINT,kind TEXT,order_no TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE dukkan_cari_entries(id BIGINT PRIMARY KEY,store_id BIGINT,party_id BIGINT,debit NUMERIC DEFAULT 0,credit NUMERIC DEFAULT 0,description TEXT,invoice_id BIGINT,payment_id BIGINT,created_at TIMESTAMPTZ DEFAULT NOW(),corrected_document_date DATE);
CREATE TABLE dukkan_cari_import_entries(id BIGINT PRIMARY KEY,store_id BIGINT,party_id BIGINT,entry_id BIGINT UNIQUE REFERENCES dukkan_cari_entries(id),kind TEXT,document_date DATE,document_no TEXT,revision INT DEFAULT 1,voided_at TIMESTAMPTZ);
CREATE TABLE dukkan_cari_import_lines(id BIGSERIAL PRIMARY KEY,import_entry_id BIGINT REFERENCES dukkan_cari_import_entries(id));
CREATE TABLE dukkan_archive_invoice_audit(id BIGSERIAL PRIMARY KEY,store_id BIGINT,import_entry_id BIGINT REFERENCES dukkan_cari_import_entries(id));
CREATE TABLE dukkan_cari_openings(store_id BIGINT,party_id BIGINT,entry_id BIGINT REFERENCES dukkan_cari_entries(id),opened_on DATE);
CREATE TABLE dukkan_cari_excel_rows(id BIGSERIAL PRIMARY KEY,store_id BIGINT,party_id BIGINT,entry_id BIGINT REFERENCES dukkan_cari_entries(id));
CREATE TABLE dukkan_cari_movement_audit(id BIGSERIAL PRIMARY KEY,store_id BIGINT,party_id BIGINT,entry_id BIGINT,actor_id INT,previous_data JSONB NOT NULL,next_data JSONB NOT NULL,reason TEXT NOT NULL);
INSERT INTO dukkan_parties VALUES(1,1,'Örnek Cari'),(2,1,'Diğer Cari'),(3,2,'Başka Mağaza');
INSERT INTO dukkan_banks VALUES(1,1,'Örnek Banka');
INSERT INTO dukkan_products(id,store_id,name,sku,unit) VALUES(1,1,'Ürün','STK-1','adet');
INSERT INTO dukkan_invoices(id,store_id,party_id,kind,invoice_no,status,subtotal,tax_total,grand_total,shipping_type) VALUES(1,1,1,'sale','S-1','posted',1000,200,1200,'Ambar');
INSERT INTO dukkan_invoice_lines(invoice_id,product_id,quantity,unit_price,tax_rate,line_total) VALUES(1,1,2,500,20,1200);
INSERT INTO dukkan_payments VALUES(1,1,1,'collection','bank',1,300,'havale','2026-12-25','D-1'),(2,1,1,'collection','cash',NULL,50,NULL,'2026-12-25',NULL);
INSERT INTO dukkan_bank_movements(store_id,bank_id,amount,type,payment_id) VALUES(1,1,300,'collection',1),(1,1,75,'deposit',NULL);
INSERT INTO dukkan_cari_entries(id,store_id,party_id,debit,credit,description,invoice_id,payment_id) VALUES(1,1,1,1200,0,'Satış',1,NULL),(2,1,1,0,300,'Tahsilat',NULL,1),(3,1,1,0,50,'Nakit',NULL,2),(4,1,1,0,5000,'Arşiv havale',NULL,NULL),(5,1,1,700,0,'Açılış bakiyesi',NULL,NULL),(6,1,1,10,0,'Excel farkı',NULL,NULL),(7,1,1,900,0,'Arşiv satış',NULL,NULL);
INSERT INTO dukkan_cari_import_entries(id,store_id,party_id,entry_id,kind,document_date,document_no) VALUES(1,1,1,4,'collection','2026-01-05','924'),(2,1,1,7,'sale','2026-01-06','925');
INSERT INTO dukkan_cari_import_lines(import_entry_id) VALUES(1);
INSERT INTO dukkan_archive_invoice_audit(store_id,import_entry_id) VALUES(1,1);
INSERT INTO dukkan_cari_openings VALUES(1,1,5,'2026-01-01');
INSERT INTO dukkan_cari_excel_rows(store_id,party_id,entry_id) VALUES(1,1,6);
`;
const setup=async()=>{
 const db=new PGlite();await db.exec(TABLES);
 // node-postgres reports DELETE counts in rowCount.
 const c={query:async(sql:string,values?:unknown[])=>{const r=await db.query(sql,values as any[]);return {rows:r.rows,rowCount:/^\s*SELECT/i.test(sql)?r.rows.length:r.affectedRows};}} as unknown as PoolClient;
 const token=async(id:number)=>movementToken((await c.query("SELECT "+CARI_MOVEMENT_FIELDS+" FROM dukkan_cari_entries e "+CARI_MOVEMENT_JOINS+" WHERE e.id=$1",[id])).rows[0]);
 const count=async(t:string,where="TRUE")=>Number((await c.query(`SELECT COUNT(*) AS n FROM ${t} WHERE ${where}`)).rows[0].n);
 const remove=async(id:number,party=1,store=1,t?:string)=>deleteCariMovement(c,store,party,id,9,{token:t||await token(id),reason:""});
 return {db,c,token,count,remove};
};
test("deleting a bank collection also removes its payment and bank record",async()=>{
 const x=await setup();
 try{
  assert.deepEqual(await x.remove(2),{id:2,deleted:true,bankUpdated:true});
  assert.equal(await x.count("dukkan_cari_entries","id=2"),0);assert.equal(await x.count("dukkan_payments","id=1"),0);
  assert.equal(await x.count("dukkan_bank_movements"),1,"the unrelated deposit stays");
  const audit=(await x.c.query("SELECT * FROM dukkan_cari_movement_audit")).rows[0];
  assert.equal(audit.previous_data.bank_snapshot.length,1);assert.equal(Number(audit.previous_data.payment_amount),300);assert.deepEqual(audit.next_data,{deleted:true});
  await x.remove(3);assert.equal(await x.count("dukkan_payments"),0);
 }finally{await x.db.close();}
});
test("archived, opening and Excel movements are removed with the rows that point at them",async()=>{
 const x=await setup();
 try{
  for(const id of [4,5,6])await x.remove(id);
  assert.equal(await x.count("dukkan_cari_entries","id IN (4,5,6)"),0);
  assert.equal(await x.count("dukkan_cari_import_entries"),1);
  for(const t of ["dukkan_cari_import_lines","dukkan_archive_invoice_audit","dukkan_cari_openings","dukkan_cari_excel_rows"])assert.equal(await x.count(t),0,t);
  assert.equal(await x.count("dukkan_cari_movement_audit"),3);
 }finally{await x.db.close();}
});
test("invoices, stale tokens and other accounts are refused without changes",async()=>{
 const x=await setup();
 try{
  await assert.rejects(x.remove(1),{status:403});await assert.rejects(x.remove(7),{status:403});
  const old=await x.token(3);await x.c.query("UPDATE dukkan_cari_entries SET description='değişti' WHERE id=3");
  await assert.rejects(x.remove(3,1,1,old),{status:409});
  await assert.rejects(x.remove(3,2),(e:any)=>e.status>=400);await assert.rejects(x.remove(3,3,2),(e:any)=>e.status>=400);
  await x.c.query("INSERT INTO dukkan_bank_movements(store_id,bank_id,amount,type,payment_id) VALUES(1,1,300,'collection',1)");
  await assert.rejects(x.remove(2),{status:409});
  assert.equal(await x.count("dukkan_cari_entries"),7);assert.equal(await x.count("dukkan_cari_movement_audit"),0);
 }finally{await x.db.close();}
});
test("today's list has no stock or import rows and the PDF queries return line detail",async()=>{
 const x=await setup();
 try{
  const rows=(await x.c.query(dukkanTodaySql,[1,100,0])).rows;
  assert.ok(rows.length>0);assert.ok(rows.every(r=>!/stock|archive/.test(r.kind)));assert.equal(Number(rows[0].total_count),rows.length);
  const line=(await x.c.query(dukkanTodayLinesSql,[1,["1"]])).rows[0];assert.equal(line.name,"Ürün");assert.equal(Number(line.line_total),1200);
  assert.equal((await x.c.query(dukkanTodayLinesSql,[2,["1"]])).rows.length,0);
  assert.equal((await x.c.query(dukkanTodayInvoicesSql,[1,["1"]])).rows[0].shipping_type,"Ambar");
  assert.equal((await x.c.query(dukkanTodayPaymentsSql,[1,["1"]])).rows[0].bank,"Örnek Banka");
 }finally{await x.db.close();}
});
test("only operations dated today are listed, whenever they were entered",async()=>{
 const x=await setup();
 try{
  const today="(NOW() AT TIME ZONE 'Europe/Istanbul')::date";
  await x.c.query("UPDATE dukkan_payments SET paid_on="+today+" WHERE id=1");
  await x.c.query("UPDATE dukkan_payments SET paid_on="+today+"-1 WHERE id=2");
  await x.c.query("UPDATE dukkan_invoices SET issued_at="+today+"-3");
  await x.c.query("UPDATE dukkan_cari_entries SET corrected_document_date="+today+"-2 WHERE id=6");
  await x.c.query("INSERT INTO dukkan_instruments(id,store_id,party_id,kind,direction,document_no,amount,issued_on) VALUES(1,1,1,'cheque','received','C1',10,"+today+"),(2,1,1,'cheque','received','C2',10,"+today+"+1)");
  await x.c.query("INSERT INTO dukkan_invoices(id,store_id,party_id,kind,invoice_no,grand_total,issued_at,created_at) VALUES(2,1,1,'sale','S-2',5,"+today+",NOW()-INTERVAL '3 days')");
  const ids=async()=>(await x.c.query(dukkanTodaySql,[1,100,0])).rows.map(r=>r.id).sort();
  assert.deepEqual(await ids(),["bank:2","instrument:1","invoice:2","payment:1"]);
  await x.c.query("UPDATE dukkan_cari_openings SET opened_on="+today);
  assert.ok((await ids()).includes("cari:5"));
 }finally{await x.db.close();}
});

test("today's list includes B2B sales, their collections and cari documents dated today",async()=>{
 const x=await setup();
 try{
  const today="(NOW() AT TIME ZONE 'Europe/Istanbul')::date",old="NOW()-INTERVAL '3 days'";
  await x.c.query("UPDATE dukkan_products SET b2b_product_id='P1' WHERE id=1");
  await x.c.query("INSERT INTO b2b_orders(id,order_number,total_amount) VALUES('1','CLK-1',100),('2','CLK-2',200),('3','TEST-3',300)");
  await x.c.query("INSERT INTO b2b_orders(id,order_number,total_amount,items) VALUES('4','CLK-4',400,'[{\"productId\":\"P1\",\"supplierId\":\"9\"}]'),('5','CLK-5',500,'[{\"productId\":\"OTHER\"}]')");
  await x.c.query("INSERT INTO b2b_orders(id,order_number,total_amount,payment_method,payment_status,created_at) VALUES('6','CLK-6',600,'bank_transfer','bank_confirmed',"+old+"),('7','CLK-7',700,'bank_transfer','customer_reported_paid',NOW())");
  await x.c.query("INSERT INTO b2b_orders(id,order_number,total_amount,fulfillment_status) VALUES('8','CLK-8',800,'cancelled')");
  await x.c.query("INSERT INTO b2b_orders(id,order_number,total_amount,created_at) VALUES('9','CLK-9',900,"+old+")");
  await x.c.query("INSERT INTO b2b_bank_payment_approvals(order_id) VALUES('6')");
  await x.c.query("INSERT INTO dukkan_invoices(id,store_id,party_id,kind,invoice_no,grand_total,issued_at,b2b_order_id) VALUES(20,1,1,'sale','S-20',200,"+today+",'2')");
  await x.c.query("INSERT INTO dukkan_cari_entries(id,store_id,party_id,debit,credit,description,invoice_id) VALUES(20,1,1,200,0,'Satış',20),(21,1,1,0,200,'Tahsilat',20)");
  await x.c.query("UPDATE dukkan_cari_import_entries SET document_date="+today+" WHERE id=1");
  const rows=(await x.c.query(dukkanTodaySql,[1,100,0])).rows,ids=rows.map(r=>r.id);
  assert.deepEqual(ids.filter(id=>id.startsWith("b2b:")).sort(),["b2b:1","b2b:6"],"only paid, own, uninvoiced sales of today");
  assert.ok(ids.includes("invoice:20"));assert.ok(ids.includes("b2b-collection:21"));assert.ok(!ids.includes("cari:20"));
  assert.ok(ids.includes("cari:4"));assert.ok(!ids.includes("cari:7"));
  assert.equal(new Set(ids).size,ids.length);
  assert.ok((await x.c.query(dukkanTodaySql,[2,100,0])).rows.every(r=>!r.id.startsWith("b2b")));
 }finally{await x.db.close();}
});
