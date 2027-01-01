import assert from "node:assert/strict";
import {test} from "node:test";
import express from "express";
import type {AddressInfo} from "node:net";
import {calculateB2BInvoice,calculateOrderInvoice,selectInvoiceLines} from "../shared/edm-b2b-billing";
import {installmentEvidence} from "./iyzico";
import {invoiceQuantity,orderDraftSource,registerOfficialDraftRoutes} from "./edm-official-drafts";

// Piece quantities and excluded lines, from saving the draft to the official
// XML. There is no EDM traffic here: any outgoing call fails the test.
const items=[
  {name:"Soba",quantity:20,unitsPerBox:1,totalUnits:20,total:"17000.00"},
  {name:"Soba ayağı",quantity:1,unitsPerBox:20,totalUnits:20,total:"4000.00"},
];
const billing={taxNumber:"9876543210",companyName:"Alıcı Ltd",taxOffice:"Kadıköy",city:"İstanbul",district:"Kadıköy",addressLine:"Alıcı Sk. No: 2"};
const recipient={name:"Alıcı Ltd",taxId:"9876543210",taxOffice:"Kadıköy",city:"İstanbul",district:"Kadıköy",address:"Alıcı Sk. No: 2"};
const issuer={party:{name:"Örnek Satıcı A.Ş.",taxId:"1234567890",taxOffice:"Merkez",city:"İstanbul",district:"Fatih",address:"Test Cd. No: 1"},alias:"urn:mail:defaultgb@example.invalid"};
const discount={bankTransferDiscount:{rate:4,subtotal:21000,discountAmount:840,total:20160}};

test("quantities are pieces only when the order recorded a consistent koli size",()=>{
  assert.deepEqual(invoiceQuantity(items[1]),{quantity:20,unit:"adet",boxes:1,unitsPerBox:20});
  assert.deepEqual(invoiceQuantity({quantity:3,unitsPerBox:12}),{quantity:36,unit:"adet",boxes:3,unitsPerBox:12});
  assert.deepEqual(invoiceQuantity({quantity:3}),{quantity:3,unit:"koli"});
  assert.deepEqual(invoiceQuantity({quantity:3,unitsPerBox:12,totalUnits:30}),{quantity:3,unit:"koli"});
});
test("excluded lines take their own share of the discount with them",()=>{
  const lines=[{name:"A",quantity:1,grossMinor:1700000},{name:"B",quantity:1,grossMinor:400000}];
  assert.deepEqual(selectInvoiceLines(lines,[{index:1,name:"B"}],84000,2016000),{lines:[lines[0]],discountMinor:68000,totalMinor:1632000,feeMinor:0});
  assert.equal(selectInvoiceLines(lines,[],84000,2016000)?.lines,lines);
  assert.equal(selectInvoiceLines(lines,[{index:1,name:"A"}],84000,2016000),null);
  assert.equal(selectInvoiceLines(lines,[{index:1,name:"B"},{index:1,name:"B"}],84000,2016000),null);
  assert.equal(selectInvoiceLines(lines,[{index:0,name:"A"},{index:1,name:"B"}],84000,2016000),null);
  assert.equal(selectInvoiceLines(lines,[{index:1,name:"B"}],0,2184410),null);
});

async function setup(payment?:Record<string,unknown>|Error){
  const {PGlite}=await import("@electric-sql/pglite");
  const db=new PGlite();
  await db.exec(`CREATE TABLE users(id int,role text,company_name text,tax_number text,is_active int,application_status text);
    CREATE TABLE b2b_orders(id text,order_number text,created_at timestamptz,user_id int,total_amount numeric,status text,payment_status text,items jsonb,billing_details jsonb,payment_method text,checkout_trace jsonb,shipping_method text,shipping_details jsonb,fulfillment_status text);
    CREATE TABLE edm_official_drafts(id uuid,request_id uuid,payload jsonb,net_minor bigint,tax_minor bigint,total_minor bigint,created_at timestamptz default now());
    CREATE TABLE b2b_invoices(id bigint,user_id int,order_number text,invoice_number text,total_amount numeric,created_at timestamptz,source text);
    CREATE TABLE b2b_invoice_documents(invoice_id bigint,order_id text);
    CREATE TABLE edm_b2b_official_links(order_id text primary key,draft_id uuid,uuid uuid,invoice_number text,archive boolean,pdf bytea,linked_at timestamptz default now());
    CREATE TABLE edm_b2b_send_attempts(order_id text primary key,draft_id uuid,uuid uuid,state text,invoice_number text,provider_status text,provider_detail jsonb,created_at timestamptz default now());
    CREATE TABLE dukkan_stores(id int,name text);CREATE TABLE dukkan_b2b_party_links(store_id int,user_id int,party_id int);
    CREATE TABLE dukkan_parties(id int,store_id int,type text,name text,tax_number text,tax_office text,address text,city text,district text);
    INSERT INTO users VALUES(1,'b2b_customer','Alıcı Ltd','9876543210',1,'approved');
    INSERT INTO dukkan_stores VALUES(1,'Çalışkan Group');INSERT INTO dukkan_b2b_party_links VALUES(1,1,5);
    INSERT INTO dukkan_parties VALUES(5,1,'customer','Alıcı Ltd','9876543210','Kadıköy','Alıcı Sk. No: 2','İstanbul','Kadıköy');`);
  await db.query("INSERT INTO b2b_orders VALUES('o1','CLK-1',now(),1,20160,'processing','bank_confirmed',$1,$2,'bank_transfer',$3,'cargo','{}',null)",[JSON.stringify(items),JSON.stringify(billing),JSON.stringify(discount)]);
  const query=async(sql:string,params?:unknown[])=>{if(/^\s*(CREATE TABLE|DO \$|ALTER TABLE)/.test(sql))return {rows:[],rowCount:0};const r=await db.query(sql,params as any[]);return {...r,rowCount:r.affectedRows||r.rows.length};};
  const env:Record<string,string>={EDM_MODE:"production",EDM_B2B_ISSUER_JSON:JSON.stringify(issuer)};
  const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
  const realFetch=globalThis.fetch;
  globalThis.fetch=(async(url:string,options:RequestInit)=>{if(String(url).startsWith("http://127.0.0.1"))return realFetch(url,options);throw Error("unexpected EDM call");}) as typeof fetch;
  if(payment)await db.exec("ALTER TABLE b2b_orders ADD COLUMN payment_id text;UPDATE b2b_orders SET total_amount=21844.10,payment_method='card',payment_status='SUCCESS',payment_id='777',checkout_trace='{\"result\":\"SUCCESS\"}'");
  const asked:string[]=[];
  const app=express();app.use(express.json());
  registerOfficialDraftRoutes(app,(_q,_s,next)=>next(),{query,connect:async()=>({query,release(){}})} as any,(async(id:string)=>{asked.push(id);if(payment instanceof Error)throw payment;return payment??{};}) as any);
  const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));
  const root="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/admin/edm/b2b-orders";
  const get=async(path:string)=>(await realFetch(root+path)).json();
  const post=async(path:string,body:unknown)=>{const r=await realFetch(root+"/o1"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});return {status:r.status,text:await r.text()};};
  const close=async()=>{server.close();globalThis.fetch=realFetch;for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}await db.close();};
  return {db,get,post,close,asked};
}
const draft={recipient,profile:"TEMELFATURA",confirmed:true};

test("an invoice with every line lists pieces and equals the order total",async()=>{
  const t=await setup();
  try{
    const view=await t.get("/o1");
    assert.deepEqual(view.reasons,[]);
    assert.deepEqual(view.lines.map((l:any)=>[l.quantity,l.unit,l.boxes,l.unitsPerBox]),[[20,"adet",20,1],[20,"adet",1,20]]);
    const saved=await t.post("/draft",{...draft,rates:[20,20]});assert.equal(saved.status,201,saved.text);
    const xml=await t.post("/xml-download",{});assert.equal(xml.status,200,xml.text);
    assert.equal(xml.text.match(/<cbc:InvoicedQuantity unitCode="C62">20</g)?.length,2);
    assert.ok(!xml.text.includes('unitCode="BX"'));
    assert.match(xml.text,/PayableAmount currencyID="TRY">20160\.00</);
    assert.equal((await t.get("?tab=issued")).rows[0].excluded_count,0);
  }finally{await t.close();}
});
test("an excluded line stays off the official XML and is recorded on the draft",async()=>{
  const t=await setup();
  try{
    for(const excluded of [[{index:1,name:"Soba"}],[{index:5,name:"Soba"}],[{index:0,name:"Soba"},{index:1,name:"Soba ayağı"}]])
      assert.equal((await t.post("/draft",{...draft,rates:[20],excluded})).status,409);
    const excluded=[{index:1,name:"Soba ayağı"}];
    assert.equal((await t.post("/draft",{...draft,rates:[20,20],excluded})).status,409);
    const saved=await t.post("/draft",{...draft,rates:[20],excluded});assert.equal(saved.status,201,saved.text);
    const check=JSON.parse((await t.post("/xml-check",{})).text);assert.equal(check.valid,true,JSON.stringify(check));
    const xml=(await t.post("/xml-download",{})).text;
    assert.ok(!xml.includes("Soba ayağı"));
    assert.match(xml,/LineCountNumeric>1</);assert.match(xml,/PayableAmount currencyID="TRY">16320\.00</);
    const view=await t.get("/o1");
    assert.equal(view.lines.length,1);assert.equal(view.totalMinor,1632000);
    assert.deepEqual(view.draft.payload.excludedLines,[{index:1,name:"Soba ayağı",quantity:20,unit:"adet",grossMinor:400000}]);
    assert.equal(view.draft.payload.orderTotalMinor,2016000);
    const row=(await t.get("?tab=issued")).rows[0];
    assert.equal(row.excluded_count,1);assert.equal(Number(row.total_amount),16320);
  }finally{await t.close();}
});
test("a draft saved before piece quantities still produces the same koli document",async()=>{
  const t=await setup();
  try{
    const source=orderDraftSource({order_number:"CLK-1",payment_status:"bank_confirmed",payment_method:"bank_transfer",status:"processing",total_amount:"20160.00",billing_details:billing,items,checkout_trace:discount});
    const totals=calculateB2BInvoice(items.map((l,i)=>({name:l.name,quantity:l.quantity,grossMinor:source.lines[i].grossMinor})),[20,20],84000,2016000)!;
    await t.db.query("INSERT INTO edm_official_drafts VALUES('4a7d2053-fbe3-4e06-821e-b816da575e43','4a7d2053-fbe3-4e06-821e-b816da575e44',$1,1680000,336000,2016000)",[JSON.stringify({mode:"production",orderId:"o1",orderNumber:"CLK-1",recipient,profile:"TEMELFATURA",calculationVersion:2,lines:totals.lines,totals,unit:"box"})]);
    const xml=await t.post("/xml-download",{});assert.equal(xml.status,200,xml.text);
    assert.match(xml.text,/unitCode="BX">20</);assert.match(xml.text,/unitCode="BX">1</);
    assert.deepEqual((await t.get("/o1")).lines.map((l:any)=>l.unit),["koli","koli"]);
  }finally{await t.close();}
});
const paid={status:"success",paymentStatus:"SUCCESS",paymentId:"777",basketId:"CLK-1",currency:"TRY",price:21000,paidPrice:21844.1,installment:3};

test("an installment fee becomes its own line at the VAT rate of the goods",()=>{
  const lines=[{name:"A",quantity:1,grossMinor:1700000},{name:"B",quantity:1,grossMinor:400000}];
  const one=calculateOrderInvoice({lines,rates:[20,20],discountMinor:0,totalMinor:2184410,feeMinor:84410,installmentCount:3})!;
  assert.deepEqual(one.lines.slice(2).map(l=>[l.name,l.vat,l.grossMinor,l.netMinor,l.taxMinor,l.fee]),[["Vade farkı (3 taksit)",20,84410,70342,14068,true]]);
  assert.equal(one.totalMinor,2184410);
  const mixed=calculateOrderInvoice({lines,rates:[20,10],discountMinor:0,totalMinor:2184410,feeMinor:84410,installmentCount:3});
  if(mixed)assert.equal(mixed.lines.slice(2).reduce((s,l)=>s+l.grossMinor,0),84410);
  assert.equal(calculateOrderInvoice({lines,rates:[20,20],discountMinor:0,totalMinor:2184410,feeMinor:84410,installmentCount:1}),null);
  assert.equal(calculateOrderInvoice({lines,rates:[20,20],discountMinor:100,totalMinor:2184310,feeMinor:84410,installmentCount:3}),null);
  const partial=selectInvoiceLines(lines,[{index:1,name:"B"}],0,2184410,84410)!;
  assert.equal(partial.feeMinor,68332);assert.equal(partial.totalMinor,1768332);
  assert.equal(installmentEvidence({}),null);
  assert.equal(installmentEvidence({...paid,price:"21000.00000000"})?.basketTotal,"21000.00");
});
test("a verified installment payment can be invoiced for exactly the amount charged",async()=>{
  const t=await setup(paid);
  try{
    const before=await t.get("/o1");
    assert.equal(before.needsInstallmentCheck,true);assert.match(before.reasons.join(),/Taksit farkı/);
    assert.equal((await t.post("/draft",{...draft,rates:[20,20]})).status,409);
    const verified=await t.post("/verify-installment",{});assert.equal(verified.status,200,verified.text);
    assert.deepEqual(JSON.parse(verified.text),{count:3,feeMinor:84410});assert.deepEqual(t.asked,["777"]);
    const view=await t.get("/o1");
    assert.deepEqual([view.reasons,view.feeMinor,view.installmentCount],[[],84410,3]);
    assert.equal((await t.db.query("SELECT checkout_trace->>'result' AS r FROM b2b_orders")).rows[0].r,"SUCCESS");
    const saved=await t.post("/draft",{...draft,rates:[20,20]});assert.equal(saved.status,201,saved.text);
    const check=JSON.parse((await t.post("/xml-check",{})).text);assert.equal(check.valid,true,JSON.stringify(check));
    const xml=(await t.post("/xml-download",{})).text;
    assert.match(xml,/PayableAmount currencyID="TRY">21844\.10</);assert.match(xml,/LineCountNumeric>3</);assert.match(xml,/Vade farkı \(3 taksit\)/);
    const drafted=await t.get("/o1");assert.equal(drafted.lines.length,3);assert.equal(drafted.totalMinor,2184410);
  }finally{await t.close();}
});
test("a card difference stays blocked when iyzico does not confirm an installment fee",async()=>{
  for(const answer of [{...paid,installment:1},{...paid,paidPrice:21844},{...paid,price:20000},{...paid,basketId:"OTHER"},{...paid,paymentId:"1"},{...paid,paymentStatus:"FAILURE"},{...paid,installment:undefined},Error("kapalı")]){
    const t=await setup(answer);
    try{
      assert.ok([409,502].includes((await t.post("/verify-installment",{})).status));
      assert.equal((await t.get("/o1")).needsInstallmentCheck,true);
    }finally{await t.close();}
  }
});
test("half-kuruş VAT rounding never blocks an invoice or changes the charged amount",async()=>{
  const heater=calculateB2BInvoice([{name:"A",quantity:20,grossMinor:1700000}],[10],0,1700000)!;
  assert.deepEqual([heater.netMinor,heater.taxMinor,heater.totalMinor],[1545455,154545,1700000]);
  for(const vat of [1,10,20])for(let gross=200;gross<60000;gross+=7){
    const t=calculateB2BInvoice([{name:"A",quantity:1,grossMinor:gross}],[vat],0,gross);
    assert.ok(t,vat+" "+gross);assert.equal(t.netMinor+t.taxMinor,gross);
    // Net and VAT are each within half a kuruş of the exact share.
    assert.ok(Math.abs(t.netMinor-gross*100/(100+vat))<=0.5+1e-6&&Math.abs(t.taxMinor-gross*vat/(100+vat))<=0.5+1e-6);
  }
  const t=await setup(paid);
  try{
    await t.post("/verify-installment",{});
    const saved=await t.post("/draft",{...draft,rates:[10,20]});assert.equal(saved.status,201,saved.text);
    const check=JSON.parse((await t.post("/xml-check",{})).text);assert.equal(check.valid,true,JSON.stringify(check));
    const xml=(await t.post("/xml-download",{})).text;
    assert.match(xml,/PayableAmount currencyID="TRY">21844\.10</);assert.match(xml,/LineCountNumeric>4</);
  }finally{await t.close();}
});
