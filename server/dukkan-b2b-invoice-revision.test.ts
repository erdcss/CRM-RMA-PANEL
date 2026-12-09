import test from "node:test";
import assert from "node:assert/strict";
import {reviseDukkanSalesInvoice} from "./dukkan-sales-invoice-revisions";
import type {PoolClient} from "pg";
function fixture(status="paid",received=false){
 const queries:{sql:string;params:any[]}[]=[];
 const doc={id:17,store_id:1,party_id:5,kind:"sale",status:"posted",revision:0,invoice_no:"10000000000017",b2b_order_id:"42",grand_total:120};
 const client={query:async(sql:string,params:any[]=[])=>{
  queries.push({sql,params});
  if(sql.startsWith("SELECT b2b_order_id"))return {rows:[{b2b_order_id:"42"}],rowCount:1};
  if(sql.startsWith("SELECT id,fulfillment_status"))return {rows:[{id:"42",status,fulfillment_status:status}],rowCount:1};
  if(sql.startsWith("SELECT * FROM dukkan_invoices"))return {rows:[doc],rowCount:1};
  if(sql.startsWith("SELECT product_id,quantity"))return {rows:[{product_id:8,quantity:2,unit_price:50,tax_rate:20,line_total:120}],rowCount:1};
  if(sql.startsWith("SELECT 1 FROM dukkan_b2b_return_receipts"))return {rows:received?[{}]:[],rowCount:received?1:0};
  if(sql.startsWith("UPDATE dukkan_invoices"))return {rows:[{...doc,revision:1}],rowCount:1};
  return {rows:[{id:8}],rowCount:1};
 }} as unknown as PoolClient;
 return {client,queries};
}
const base={storeId:1,invoiceId:17,actorId:1,expectedRevision:0};
test("B2B edit preserves verified collection and unchanged stock",async()=>{
 const {client,queries}=fixture();
 await reviseDukkanSalesInvoice(client,{...base,action:"edit",payload:{partyId:5,kind:"sale",shippingType:"Kargo",lines:[{productId:8,quantity:2,unitPrice:50,taxRate:20}]}});
 assert.equal(queries.filter(q=>q.sql.startsWith("UPDATE dukkan_products")).length,0);
 assert.ok(queries.some(q=>q.sql.includes("DELETE FROM dukkan_cari_entries")&&q.sql.includes("debit>0 AND credit=0")));
 assert.ok(queries.some(q=>q.sql.startsWith("UPDATE dukkan_invoices")&&q.params.includes("Kargo")));
});
test("B2B void reverses sale stock but keeps collection",async()=>{
 const {client,queries}=fixture();
 await reviseDukkanSalesInvoice(client,{...base,action:"delete"});
 assert.ok(queries.some(q=>q.sql.startsWith("UPDATE dukkan_products")&&q.params[2]===2));
 assert.ok(queries.some(q=>q.sql.includes("DELETE FROM dukkan_cari_entries")&&q.sql.includes("debit>0 AND credit=0")));
});
test("B2B shipped and received returns cannot be voided",async()=>{
 await assert.rejects(reviseDukkanSalesInvoice(fixture("shipped").client,{...base,action:"delete"}),/Sevk/);
 await assert.rejects(reviseDukkanSalesInvoice(fixture("paid",true).client,{...base,action:"delete"}),/iade/);
});
test("B2B linked customer cannot be swapped",async()=>{
 await assert.rejects(reviseDukkanSalesInvoice(fixture().client,{...base,action:"edit",payload:{partyId:6,kind:"sale",lines:[{productId:8,quantity:2,unitPrice:50,taxRate:20}]}}),/tahsilat/);
});
