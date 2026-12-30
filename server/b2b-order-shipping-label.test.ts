import test from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {b2bOrderShippingLabel} from "./b2b-order-shipping-label";
import {shippingBarcode} from "../client/src/components/dukkan-shipping";

test("a paid freight order can be labelled before it is invoiced",async()=>{
 const db=new PGlite();
 await db.exec(`CREATE TABLE dukkan_stores(id INT,name TEXT);INSERT INTO dukkan_stores VALUES(1,'ÇALIŞKAN GROUP');
  CREATE TABLE dukkan_invoice_form_templates(store_id INT,kind TEXT,settings JSONB);
  CREATE TABLE dukkan_b2b_party_links(store_id INT,user_id INT,party_id INT);INSERT INTO dukkan_b2b_party_links VALUES(1,5,9);
  CREATE TABLE dukkan_parties(id INT,store_id INT,type TEXT,name TEXT,address TEXT,district TEXT,city TEXT,shipping_address TEXT,shipping_city TEXT,shipping_district TEXT,phone TEXT,mobile_number TEXT,phone_secondary TEXT,contact_primary TEXT);
  INSERT INTO dukkan_parties(id,store_id,type,name,address,phone) VALUES(9,1,'customer','Cari','Cari sokak','111');
  CREATE TABLE dukkan_invoices(id INT,store_id INT,b2b_order_id TEXT,status TEXT);
  CREATE TABLE b2b_orders(id TEXT,order_number TEXT,user_id INT,customer_email TEXT,items JSONB,billing_details JSONB,shipping_method TEXT,shipping_address JSONB,shipping_details JSONB,fulfillment_status TEXT,status TEXT,payment_method TEXT,payment_status TEXT);`);
 const add=(id:string,method:string,pay:string,state:string|null=null)=>db.query("INSERT INTO b2b_orders VALUES($1,$2,5,'m@x.com',$3,$4,$5,$6,$7,$8,'paid','bank_transfer',$9)",[id,"CLK-20261229101112-AB12CD",JSON.stringify([{quantity:2},{quantity:3}]),JSON.stringify({companyName:"Örnek Ltd"}),method,JSON.stringify({addressLine:"Teslim sokak",district:"Merkez",city:"Uşak",phone:"222",recipient:"Ali"}),JSON.stringify({companyName:"yıltürk ambarı",phone:"+90 507 677 00 52"}),state,pay]);
 await add("a","freight","bank_confirmed");await add("b","cargo","bank_confirmed");await add("c","freight","pending");await add("d","freight","bank_confirmed","cancelled");
 const label:any=await b2bOrderShippingLabel(db as any,1,"a");
 assert.deepEqual([label.invoiceNo,label.shippingType,label.packageCount,label.freightName,label.freightPhone],["CLK-20261229101112-AB12CD","Ambar",5,"yıltürk ambarı","+90 507 677 00 52"]);
 assert.deepEqual(label.receiver,{name:"Örnek Ltd",address:"Teslim sokak / Merkez / Uşak",phone:"222",contact:"Ali"});
 assert.deepEqual(label.receiverRegion,{city:"Uşak",district:"Merkez"});
 assert.match(label.sender.name,/ÇALIŞKAN GROUP/);
 for(const [id,status] of [["b",409],["c",404],["d",409],["yok",404],["a b",400]] as const)await assert.rejects(b2bOrderShippingLabel(db as any,1,id),(e:any)=>e.status===status);
 await db.query("INSERT INTO dukkan_invoices VALUES(77,1,'a','posted')");
 assert.deepEqual(await b2bOrderShippingLabel(db as any,1,"a"),{invoiceId:"77"});
 await db.close();
});
test("order numbers fit on the label and invoice barcodes are unchanged",()=>{
 assert.ok(shippingBarcode("CLK-20261229101112-AB12CD").width*2<=716);
 const old=shippingBarcode("4001");assert.equal(old.width,20+6*16);assert.deepEqual(old.bars.slice(0,2),[{x:10,w:1},{x:14,w:1}]);
 assert.throws(()=>shippingBarcode("ABC"));
});
