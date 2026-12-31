import assert from "node:assert/strict";
import {test} from "node:test";
import express from "express";
import type {AddressInfo} from "node:net";
import {registerOfficialDraftRoutes} from "./edm-official-drafts";

// Linking an invoice issued by hand in the EDM portal must close the uncertain
// attempt, and must refuse when the stuck ETTN exists (or may exist) at EDM.
// All EDM calls are mocked; nothing is created or sent.
const stuck="5c305dfb-c47d-49ef-8ce5-45866fca442c";
const portal="9a8b7c6d-1111-4222-8333-444455556666";
const sender="12345678901",receiver="9876543210",order="CLK-TEST-1",number="EAR2026000000001";
const invoiceXml=(uuid:string,total="120.00",ref=order)=>`<?xml version="1.0" encoding="UTF-8"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"><cbc:ProfileID>EARSIVFATURA</cbc:ProfileID><cbc:ID>${number}</cbc:ID><cbc:UUID>${uuid}</cbc:UUID><cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode><cac:OrderReference><cbc:ID>${ref}</cbc:ID></cac:OrderReference><cac:AccountingSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="TCKN">${sender}</cbc:ID></cac:PartyIdentification></cac:Party></cac:AccountingSupplierParty><cac:AccountingCustomerParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="VKN">${receiver}</cbc:ID></cac:PartyIdentification></cac:Party></cac:AccountingCustomerParty><cac:LegalMonetaryTotal><cbc:PayableAmount currencyID="TRY">${total}</cbc:PayableAmount></cac:LegalMonetaryTotal></Invoice>`;
const fault=(code:string)=>new Response(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultcode>s:Client</faultcode><faultstring>${code}</faultstring><detail><RequestFault xmlns="http://tempuri.org/"><ERROR_SHORT_DES>${code}</ERROR_SHORT_DES></RequestFault></detail></s:Fault></s:Body></s:Envelope>`,{status:500});

async function setup(stuckAtEdm:"absent"|"present"|"error",portalTotal="120.00"){
  const {PGlite}=await import("@electric-sql/pglite");
  const db=new PGlite();
  await db.exec(`CREATE TABLE users(id int,role text,company_name text);
    CREATE TABLE b2b_orders(id text,order_number text,created_at timestamptz,user_id int,total_amount numeric,status text,payment_status text,items jsonb,billing_details jsonb,payment_method text,checkout_trace jsonb,shipping_method text,shipping_details jsonb);
    CREATE TABLE edm_official_drafts(id uuid,request_id uuid,payload jsonb,net_minor bigint,tax_minor bigint,total_minor bigint,created_at timestamptz);
    CREATE TABLE b2b_invoices(id bigint,user_id int,order_number text,invoice_number text,total_amount numeric,created_at timestamptz);
    CREATE TABLE edm_b2b_official_links(order_id text primary key,draft_id uuid unique,uuid uuid unique,invoice_number text,archive boolean,pdf bytea,linked_at timestamptz default now());
    CREATE TABLE edm_b2b_send_attempts(order_id text primary key,draft_id uuid unique,uuid uuid unique,state text,invoice_number text,provider_status text,provider_detail jsonb,created_at timestamptz default now());
    INSERT INTO users VALUES(1,'b2b_customer','Alıcı');
    INSERT INTO b2b_orders VALUES('o1','${order}',now(),1,120,'processing','bank_confirmed','[]','{}','bank_transfer',null,'freight','{}');
    INSERT INTO edm_official_drafts VALUES('4a7d2053-fbe3-4e06-821e-b816da575e43','4a7d2053-fbe3-4e06-821e-b816da575e44','{"mode":"production","orderId":"o1","orderNumber":"${order}","recipient":{"taxId":"${receiver}"},"profile":"EARSIVFATURA","calculationVersion":2}',10000,2000,12000,now());
    INSERT INTO edm_b2b_send_attempts(order_id,draft_id,uuid,state,provider_status) VALUES('o1','4a7d2053-fbe3-4e06-821e-b816da575e43','${stuck}','unknown','EDM belgeyi yükleyemedi. (SOAP_FAULT / LoadInvoice / wsdl / HTTP 500 / EDM 11047)');`);
  // node-pg reports rowCount; PGlite reports affectedRows.
  const query=async(sql:string,params?:unknown[])=>{if(/^\s*(CREATE TABLE|DO \$)/.test(sql))return {rows:[],rowCount:0};const r=await db.query(sql,params as any[]);return {...r,rowCount:r.affectedRows??r.rows.length};};
  const pool={query,connect:async()=>({query,release(){}})};
  const env={EDM_MODE:"production",EDM_PROD_USERNAME:"mock",EDM_PROD_PASSWORD:"mock",EDM_PROD_SOAP_ACTION_PREFIX:"http://example.invalid/"};
  const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  Object.assign(process.env,env);
  const calls:string[]=[];
  const realFetch=globalThis.fetch;
  globalThis.fetch=(async(url:string,options:RequestInit)=>{
    if(String(url).startsWith("http://127.0.0.1"))return realFetch(url,options);
    const body=String(options.body),op=body.match(/<(\w+)Request /)?.[1]||"";
    const uuid=body.match(/UUID[">= ]+"?([0-9a-f-]{36})/i)?.[1]?.toLowerCase();
    calls.push(op+(uuid?":"+uuid.slice(0,8):""));
    if(["SendInvoice","LoadInvoice"].includes(op))throw Error("unexpected write");
    if(op==="Login")return new Response("<LoginResponse><SESSION_ID>s</SESSION_ID></LoginResponse>");
    if(op==="Logout")return new Response("<LogoutResponse/>");
    if(uuid===stuck){
      if(stuckAtEdm==="error")return new Response("busy",{status:503});
      if(stuckAtEdm==="present"&&op==="GetInvoiceStatus")return new Response(`<GetInvoiceStatusResponse><INVOICE_STATUS UUID="${stuck}" ID="${number}"><STATUS>SEND - SUCCEED</STATUS></INVOICE_STATUS></GetInvoiceStatusResponse>`);
      return fault("11017");
    }
    if(op==="GetInvoiceStatus")return new Response(`<GetInvoiceStatusResponse><INVOICE_STATUS UUID="${portal}" ID="${number}"><STATUS>SEND - SUCCEED</STATUS></INVOICE_STATUS></GetInvoiceStatusResponse>`);
    if(op==="GetInvoice"){
      const pdf=body.includes("<INVOICE_CONTENT_TYPE xmlns=\"\">PDF");
      if(!body.includes("<DIRECTION>OUT-EARCHIVE</DIRECTION>")||!body.includes("<ISARCHIVED>false</ISARCHIVED>"))return fault("11017");
      const content=Buffer.from(pdf?"%PDF-1.4 test":invoiceXml(portal,portalTotal)).toString("base64");
      return new Response(`<GetInvoiceResponse><INVOICE UUID="${portal}" ID="${number}"><HEADER><STATUS>SEND - SUCCEED</STATUS><SENDER>${sender}</SENDER><RECEIVER>${receiver}</RECEIVER><PROFILEID>EARSIVFATURA</PROFILEID></HEADER><CONTENT>${content}</CONTENT></INVOICE></GetInvoiceResponse>`);
    }
    throw Error("unexpected "+op);
  }) as typeof fetch;
  const app=express();app.use(express.json());
  registerOfficialDraftRoutes(app,(_q,_s,next)=>next(),pool as any);
  const server=app.listen(0,"127.0.0.1");
  await new Promise(r=>server.once("listening",r));
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/admin/edm/b2b-orders/o1";
  const post=async(path:string,body:unknown)=>{const r=await realFetch(base+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  const close=async()=>{server.close();globalThis.fetch=realFetch;for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}await db.close();};
  return {db,post,calls,close};
}
test("portal-issued ETTN links only with explicit flag and closes the uncertain attempt",async()=>{
  const t=await setup("absent");
  try{
    const plain=await t.post("/official-link",{uuid:portal,archive:false,confirmed:true});
    assert.equal(plain.status,409);
    const linked=await t.post("/official-link",{uuid:portal,archive:false,confirmed:true,replaceAttempt:true});
    assert.equal(linked.status,200,JSON.stringify(linked.body));
    assert.equal(linked.body.number,number);
    const a=(await t.db.query<{state:string;provider_status:string}>("SELECT state,provider_status FROM edm_b2b_send_attempts WHERE order_id='o1'")).rows[0];
    assert.equal(a.state,"superseded");assert.match(a.provider_status,/portalından/);
    assert.equal((await t.db.query("SELECT 1 FROM edm_b2b_official_links WHERE order_id='o1'")).rows.length,1);
    // The stuck ETTN can no longer be resent or offered for resend.
    const status=await t.post("/edm-status",{});
    assert.equal(status.body.resendAllowed,false);
    assert.ok(!t.calls.some(c=>c.startsWith("LoadInvoice")||c.startsWith("SendInvoice")));
  }finally{await t.close();}
});
test("portal link is refused when the stuck ETTN exists or its status is uncertain",async()=>{
  for(const state of ["present","error"] as const){
    const t=await setup(state);
    try{
      const r=await t.post("/official-link",{uuid:portal,archive:false,confirmed:true,replaceAttempt:true});
      assert.equal(r.status,409,state);
      assert.match(r.body.error,/Mükerrer/);
      assert.equal((await t.db.query("SELECT state FROM edm_b2b_send_attempts WHERE order_id='o1'")).rows[0].state,"unknown");
      assert.equal((await t.db.query("SELECT 1 FROM edm_b2b_official_links")).rows.length,0);
    }finally{await t.close();}
  }
});
test("portal document that does not match the order total is not linked and the attempt stays open",async()=>{
  const t=await setup("absent","121.00");
  try{
    const r=await t.post("/official-link",{uuid:portal,archive:false,confirmed:true,replaceAttempt:true});
    assert.equal(r.status,422);
    assert.equal((await t.db.query("SELECT state FROM edm_b2b_send_attempts WHERE order_id='o1'")).rows[0].state,"unknown");
  }finally{await t.close();}
});
test("automatic reconciliation links a sent invoice by its saved ETTN without writing to EDM",async()=>{
  const saved=[process.env.B2B_BACKGROUND_WORKERS_ENABLED,process.env.VITE_APP_MODE,process.env.APP_SERVICE_MODE];
  process.env.B2B_BACKGROUND_WORKERS_ENABLED="true";delete process.env.VITE_APP_MODE;delete process.env.APP_SERVICE_MODE;
  const realTimeout=globalThis.setTimeout;let first:(()=>void)|undefined;
  globalThis.setTimeout=((fn:any,ms?:number,...args:any[])=>{if(ms===20_000){first=fn;return {unref(){}};}return realTimeout(fn,ms,...args);}) as any;
  let t:Awaited<ReturnType<typeof setup>>|undefined;
  try{
    t=await setup("absent");
    assert.ok(first,"reconciler starts with background workers enabled");
    await t.db.query("UPDATE edm_b2b_send_attempts SET uuid=$1,provider_status='(SOAP_FORMAT / SendInvoice / wsdl)'",[portal]);
    first!();
    let rows:any[]=[];
    for(let i=0;i<100&&!rows.length;i++){await new Promise(r=>realTimeout(r,20));rows=(await t.db.query("SELECT order_id,invoice_number FROM edm_b2b_official_links")).rows;}
    assert.deepEqual(rows,[{order_id:"o1",invoice_number:number}]);
    assert.ok(!t.calls.some(c=>c.startsWith("LoadInvoice")||c.startsWith("SendInvoice")));
  }finally{
    globalThis.setTimeout=realTimeout;await t?.close();
    ["B2B_BACKGROUND_WORKERS_ENABLED","VITE_APP_MODE","APP_SERVICE_MODE"].forEach((k,i)=>{if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i];});
  }
});
test("a document without the excluded lines links by its own total, not the order total",async()=>{
  const t=await setup("absent","100.00");
  try{
    await t.db.query("UPDATE edm_official_drafts SET total_minor=10000,payload=payload||'{\"orderTotalMinor\":12000}'::jsonb");
    const linked=await t.post("/official-link",{uuid:portal,archive:false,confirmed:true,replaceAttempt:true});
    assert.equal(linked.status,200,JSON.stringify(linked.body));
  }finally{await t.close();}
});
