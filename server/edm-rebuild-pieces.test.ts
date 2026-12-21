import assert from "node:assert/strict";
import {test} from "node:test";
import express from "express";
import type {AddressInfo} from "node:net";
import {registerOfficialDraftRoutes} from "./edm-official-drafts";

// A draft saved in boxes (calculation version 2) is never sent or previewed,
// and is rebuilt in pieces only while EDM has never seen it. No EDM calls.
const draftId="4a7d2053-fbe3-4e06-821e-b816da575e43";
const receiver="9876543210";
const items=[{name:"Ayak altı ısıtıcı",quantity:4,unitsPerBox:4,totalUnits:16,unitPrice:432,total:"6912.00"},{name:"Çelik ketıl",quantity:1,unitsPerBox:6,totalUnits:6,unitPrice:350,total:"2100.00"}];
const billing={taxNumber:receiver,companyName:"Alıcı Ltd. Şti.",city:"İstanbul",district:"Kadıköy",addressLine:"Alıcı Sk. No: 2"};
// What the old code saved: box quantities and per-box prices.
const oldLines=[{name:items[0].name,quantity:4,vat:20,unitPrice:"1440.00000000",originalGrossMinor:691200,netMinor:576000,taxMinor:115200,discountNetMinor:0},{name:items[1].name,quantity:1,vat:20,unitPrice:"1750.00000000",originalGrossMinor:210000,netMinor:175000,taxMinor:35000,discountNetMinor:0}];
const recipient={name:"Alıcı Ltd. Şti.",taxId:receiver,taxOffice:"Kadıköy",city:"İstanbul",district:"Kadıköy",address:"Alıcı Sk. No: 2"};

async function setup(withAttempt:boolean){
  const {PGlite}=await import("@electric-sql/pglite");
  const db=new PGlite();
  await db.exec(`CREATE TABLE users(id int,role text,company_name text,tax_number text,is_active int,application_status text);
    CREATE TABLE b2b_orders(id text,order_number text,created_at timestamptz,user_id int,total_amount numeric,status text,payment_status text,items jsonb,billing_details jsonb,payment_method text,checkout_trace jsonb,shipping_method text,shipping_details jsonb,fulfillment_status text);
    CREATE TABLE edm_official_drafts(id uuid,request_id uuid,payload jsonb,net_minor bigint,tax_minor bigint,total_minor bigint,created_at timestamptz);
    CREATE TABLE b2b_invoices(id bigint,user_id int,order_number text,invoice_number text,total_amount numeric,created_at timestamptz,source text);
    CREATE TABLE edm_b2b_official_links(order_id text primary key,draft_id uuid unique,uuid uuid unique,invoice_number text,archive boolean,pdf bytea,linked_at timestamptz default now());
    CREATE TABLE edm_b2b_send_attempts(order_id text primary key,draft_id uuid unique,uuid uuid unique,state text,invoice_number text,provider_status text,provider_detail jsonb,created_at timestamptz default now());
    CREATE TABLE dukkan_stores(id int,name text);
    CREATE TABLE dukkan_parties(id int,store_id int,name text,tax_number text,tax_office text,address text,city text,district text,type text);
    CREATE TABLE dukkan_b2b_party_links(store_id int,user_id int,party_id int);
    INSERT INTO users VALUES(1,'b2b_customer','Alıcı','${receiver}',1,'approved');
    INSERT INTO dukkan_stores VALUES(1,'Çalışkan Group');
    INSERT INTO dukkan_parties VALUES(7,1,'${recipient.name}','${receiver}','${recipient.taxOffice}','${recipient.address}','${recipient.city}','${recipient.district}','customer');
    INSERT INTO dukkan_b2b_party_links VALUES(1,1,7);`);
  await db.query("INSERT INTO b2b_orders VALUES('o1','CLK-PIECES',now(),1,9012,'processing','SUCCESS',$1,$2,'card',null,'cargo','{}',null)",[JSON.stringify(items),JSON.stringify(billing)]);
  const payload={mode:"production",orderId:"o1",orderNumber:"CLK-PIECES",recipient,profile:"TEMELFATURA",calculationVersion:2,lines:oldLines,totals:{lines:oldLines},discountRate:null,unit:"box"};
  await db.query("INSERT INTO edm_official_drafts VALUES($1,$2,$3,751000,150200,901200,now())",[draftId,"4a7d2053-fbe3-4e06-821e-b816da575e44",JSON.stringify(payload)]);
  if(withAttempt)await db.query("INSERT INTO edm_b2b_send_attempts(order_id,draft_id,uuid,state) VALUES('o1',$1,'5c305dfb-c47d-49ef-8ce5-45866fca442c','unknown')",[draftId]);
  // node-pg reports rowCount for SELECT too; PGlite reports affectedRows only for writes.
  const query=async(sql:string,params?:unknown[])=>{if(/^\s*(CREATE TABLE|DO \$)/.test(sql))return {rows:[],rowCount:0};const r=await db.query(sql,params as any[]);return {...r,rowCount:r.affectedRows||r.rows.length};};
  const pool={query,connect:async()=>({query,release(){}})};
  const env={EDM_MODE:"production",EDM_B2B_ISSUER_JSON:JSON.stringify({party:{name:"Örnek Satıcı A.Ş.",taxId:"1234567890",taxOffice:"Merkez",city:"İstanbul",district:"Fatih",address:"Test Cd. No: 1"},alias:"urn:mail:defaultgb@example.invalid"})};
  const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  Object.assign(process.env,env);
  const realFetch=globalThis.fetch;
  globalThis.fetch=(async(url:string,options:RequestInit)=>{if(String(url).startsWith("http://127.0.0.1"))return realFetch(url,options);throw Error("unexpected EDM call");}) as typeof fetch;
  const app=express();app.use(express.json());
  registerOfficialDraftRoutes(app,(_q,_s,next)=>next(),pool as any);
  const server=app.listen(0,"127.0.0.1");
  await new Promise(r=>server.once("listening",r));
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/admin/edm/b2b-orders/o1";
  const post=async(path:string,body:unknown)=>{const r=await realFetch(base+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const text=await r.text();return {status:r.status,body:r.headers.get("content-type")?.includes("json")?JSON.parse(text):{xml:text}};};
  const close=async()=>{server.close();globalThis.fetch=realFetch;for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}await db.close();};
  return {db,post,close};
}
const draft=async(db:any)=>(await db.query("SELECT payload,net_minor,tax_minor,total_minor FROM edm_official_drafts WHERE id=$1",[draftId])).rows[0];

test("a box-based draft is rebuilt in pieces with its saved document type and VAT, totals unchanged",async()=>{
  const t=await setup(false);
  try{
    const xml=await t.post("/xml-check",{});
    assert.equal(xml.status,409);assert.match(xml.body.error,/koli/);
    const rebuilt=await t.post("/rebuild-pieces",{confirmed:true});
    assert.equal(rebuilt.status,200,JSON.stringify(rebuilt.body));
    const d=await draft(t.db);
    assert.equal(d.payload.calculationVersion,3);assert.equal(d.payload.unit,"piece");assert.equal(d.payload.profile,"TEMELFATURA");
    assert.deepEqual(d.payload.lines.map((l:any)=>[l.quantity,l.unitPrice,l.vat]),[[16,"360.00000000",20],[6,"291.66666667",20]]);
    assert.equal(Number(d.total_minor),901200);assert.equal(Number(d.net_minor),751000);
    const again=await t.post("/rebuild-pieces",{confirmed:true});
    assert.equal(again.status,409);
    // The rebuilt draft now produces piece lines in the XML preview.
    const preview=await t.post("/xml-download",{});
    assert.equal(preview.status,200,JSON.stringify(preview.body));
    const quantities=[...String(preview.body.xml).matchAll(/<cbc:InvoicedQuantity unitCode="([^"]+)">(\d+)</g)].map(m=>m[1]+":"+m[2]);
    assert.deepEqual(quantities,["C62:16","C62:6"]);
  }finally{await t.close();}
});
test("a draft already loaded at EDM is not rewritten and cannot be resent from the panel",async()=>{
  const t=await setup(true);
  try{
    const rebuilt=await t.post("/rebuild-pieces",{confirmed:true});
    assert.equal(rebuilt.status,409);assert.match(rebuilt.body.error,/gönderilmiş/);
    assert.equal((await draft(t.db)).payload.calculationVersion,2);
    const xml=await t.post("/xml-check",{});
    assert.equal(xml.status,409);assert.match(xml.body.error,/koli/);
    assert.equal((await t.post("/rebuild-pieces",{})).status,400);
  }finally{await t.close();}
});
