import assert from "node:assert/strict";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {ensureDukkanB2BBridge} from "./dukkan-b2b-sync";
import {B2B_ORDER_STOCK_SCHEMA,deductApprovedOrderStock,deductB2BOrderStock,restoreB2BOrderStock} from "./b2b-order-stock";
import {postB2BInvoice} from "./dukkan-b2b-orders";

async function setup(){
  const pg=new PGlite();
  await pg.exec(`
    CREATE TABLE b2b_products(id TEXT PRIMARY KEY,stock INTEGER NOT NULL,updated_at TIMESTAMPTZ);
    CREATE TABLE dukkan_products(id BIGINT PRIMARY KEY,store_id BIGINT NOT NULL,sku TEXT,name TEXT,stock NUMERIC(16,3) NOT NULL,b2b_product_id TEXT,purchase_price NUMERIC,archived_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ);
    CREATE TABLE dukkan_stock_movements(id BIGSERIAL PRIMARY KEY,store_id BIGINT,product_id BIGINT,delta NUMERIC(16,3) CHECK(delta<>0),reason TEXT,invoice_id BIGINT,note TEXT,created_by INTEGER,created_at TIMESTAMPTZ DEFAULT NOW(),voided_at TIMESTAMPTZ,voided_by INTEGER,edited_at TIMESTAMPTZ,edited_by INTEGER);
    CREATE TABLE b2b_orders(id TEXT PRIMARY KEY,order_number TEXT,status TEXT,payment_method TEXT,payment_status TEXT,total_amount NUMERIC,items JSONB,billing_details JSONB,shipping_method TEXT,shipping_details JSONB,customer_email TEXT,checkout_trace JSONB,created_at TIMESTAMPTZ DEFAULT NOW(),user_id INTEGER,fulfillment_status TEXT);
    CREATE SEQUENCE dukkan_invoice_number_seq;
    CREATE TABLE dukkan_invoices(id BIGSERIAL PRIMARY KEY,store_id BIGINT,party_id BIGINT,kind TEXT,invoice_no TEXT,issued_at DATE,subtotal NUMERIC,tax_total NUMERIC,grand_total NUMERIC,request_key TEXT,created_by INTEGER,source_document_no TEXT,b2b_order_id TEXT,shipping_type TEXT,package_count INTEGER,shipping_cost_payer TEXT,shipping_cost_amount NUMERIC,shipping_carrier_name TEXT,status TEXT DEFAULT 'posted');
    CREATE TABLE dukkan_invoice_lines(invoice_id BIGINT,product_id BIGINT,quantity NUMERIC,unit_price NUMERIC,tax_rate NUMERIC,line_total NUMERIC,recorded_unit_cost NUMERIC);
    CREATE TABLE dukkan_parties(id BIGINT,store_id BIGINT,type TEXT,name TEXT,tax_number TEXT);
    CREATE TABLE dukkan_b2b_party_links(store_id BIGINT,party_id BIGINT,user_id INTEGER);
    CREATE TABLE dukkan_cari_entries(store_id BIGINT,party_id BIGINT,debit NUMERIC,credit NUMERIC,description TEXT,invoice_id BIGINT);
    CREATE TABLE dukkan_cari_import_entries(store_id BIGINT,document_no TEXT,voided_at TIMESTAMPTZ);
  `);
  await ensureDukkanB2BBridge({query:async(s:string)=>{await pg.exec(s);return {rows:[]};}} as any);
  await pg.exec(B2B_ORDER_STOCK_SCHEMA.join(";"));
  const items=JSON.stringify([{productId:"p1",quantity:10,unitsPerBox:12,totalUnits:120,total:24000},{productId:"mp-5",supplierId:3,quantity:1,totalUnits:1,total:1}].slice(0,1));
  await pg.exec("INSERT INTO b2b_products VALUES('p1',300,NULL);INSERT INTO dukkan_products(id,store_id,name,stock,b2b_product_id) VALUES(1,1,'P',300,'p1');INSERT INTO dukkan_parties VALUES(7,1,'customer','K',NULL)");
  await pg.query("INSERT INTO b2b_orders(id,order_number,status,payment_method,payment_status,total_amount,items,user_id) VALUES('o1','CLK-1','paid','bank_transfer','bank_confirmed',24000,$1,5)",[items]);
  const c={query:async(s:string,a?:unknown[])=>{const r=await pg.query<any>(s,a as any[]);return {rows:r.rows,rowCount:r.rows.length||r.affectedRows||0};}} as any;
  const stock=async()=>[Number((await pg.query<any>("SELECT stock FROM dukkan_products")).rows[0].stock),(await pg.query<any>("SELECT stock FROM b2b_products")).rows[0].stock];
  const moves=async()=>(await pg.query<any>("SELECT delta::float AS delta,reason,invoice_id,voided_at IS NOT NULL AS voided FROM dukkan_stock_movements ORDER BY id")).rows;
  return {pg,c,stock,moves};
}
const invoice={partyId:7,taxRates:[20],stockMode:"deduct" as const,confirmed:true};

test("a paid order leaves both stocks once; repeat and invoice do not deduct again",async()=>{
  const {pg,c,stock,moves}=await setup();
  try{
    await deductApprovedOrderStock(c,1,"o1",9);
    assert.deepEqual(await stock(),[180,180]);
    assert.equal((await deductApprovedOrderStock(c,1,"o1",9)).alreadyDeducted,true);
    assert.deepEqual(await stock(),[180,180]);
    await postB2BInvoice(c,1,"o1",9,invoice);
    assert.deepEqual(await stock(),[180,180]);
    const rows=await moves();
    assert.equal(rows.reduce((n,r)=>n+r.delta,0),-120);
    assert.ok(rows.every(r=>r.reason==="sale"&&r.invoice_id));
    await assert.rejects(deductApprovedOrderStock(c,1,"o1",9),/faturası var/);
  }finally{await pg.close();}
});
test("an order without an earlier deduction is still deducted by its invoice",async()=>{
  const {pg,c,stock}=await setup();
  try{await postB2BInvoice(c,1,"o1",9,invoice);assert.deepEqual(await stock(),[180,180]);}finally{await pg.close();}
});
test("cancelling before the invoice restores stock once",async()=>{
  const {pg,c,stock,moves}=await setup();
  try{
    await deductApprovedOrderStock(c,1,"o1",9);
    assert.equal(await restoreB2BOrderStock(c,"o1",9),1);
    assert.equal(await restoreB2BOrderStock(c,"o1",9),0);
    assert.deepEqual(await stock(),[300,300]);
    assert.equal((await moves())[0].voided,true);
  }finally{await pg.close();}
});
test("cancelling after a partial shipment returns only the units still in the shop",async()=>{
  const {pg,c,stock,moves}=await setup();
  try{
    await deductApprovedOrderStock(c,1,"o1",9);
    await restoreB2BOrderStock(c,"o1",9,new Map([["p1",48]]));
    assert.deepEqual(await stock(),[252,252]);
    assert.equal((await moves())[0].delta,-48);
  }finally{await pg.close();}
});
test("supplier lines are skipped and overselling keeps the B2B stock at zero",async()=>{
  const {pg,c,stock,moves}=await setup();
  try{
    await deductB2BOrderStock(c,{id:"o2",order_number:"CLK-2",items:[{productId:"mp-5",supplierId:3,totalUnits:4},{productId:"p1",totalUnits:200},{productId:"p1",totalUnits:150}]},9);
    assert.deepEqual(await stock(),[-50,0]);
    assert.equal((await moves()).length,1);
  }finally{await pg.close();}
});
