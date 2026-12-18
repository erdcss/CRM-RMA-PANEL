import {validCarrierVkn} from "../shared/edm-carrier-vkn";
import assert from "node:assert/strict";
import { test } from "node:test";
import {calculateB2BInvoice} from "../shared/edm-b2b-billing";
import {verifyB2BOfficialXml} from "./edm-official-link";
import {buildB2BInvoiceUbl} from "./edm-b2b-ubl";
import {cariBillingAddress,cariShippingAddress,resolveEdmCariRecipient,backfillB2BCariBillingAddresses,backfillShippingAddresses} from "./dukkan-b2b-customers";
import {draftSchema,orderDraftSource,netUnitFromGross,paid,paidOrderSql,registerOfficialDraftRoutes} from "./edm-official-drafts";
import express from "express";
import type { AddressInfo } from "node:net";
import { loadWarningFields, readOutgoingInvoice, registerEdmRoutes, readSoap11Actions, invoiceSearch, parseInvoiceHeaders, documentQuery, parseInvoiceDocument, turmobResponseFields, parseTurmobPreview } from "./edm";

const wsdl = `<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" xmlns:soap12="http://schemas.xmlsoap.org/wsdl/soap12/" xmlns:tns="http://tempuri.org/">
<wsdl:binding name="SOAP12" type="tns:EFaturaEDMPort"><soap12:binding transport="http://schemas.xmlsoap.org/soap/http"/><wsdl:operation name="Login"><soap12:operation soapAction="urn:wrong:Login"/></wsdl:operation></wsdl:binding>
<wsdl:binding name="SOAP11" type="tns:EFaturaEDMPort"><soap:binding transport="http://schemas.xmlsoap.org/soap/http"/>
${["Login","CheckCounter","Logout","GetInvoice","CheckUser","GetTurmob"].map(op=>`<wsdl:operation name="${op}"><soap:operation soapAction="urn:edm:${op}" style="document"/><wsdl:input><soap:body use="literal"/></wsdl:input></wsdl:operation>`).join("")}</wsdl:binding></wsdl:definitions>`;

const invoiceXml='<GetInvoiceResponse xmlns="http://tempuri.org/"><INVOICE UUID="4A7D2053-FBE3-4E06-821E-B816DA575E43" ID="TST2026000000001"><HEADER><SUPPLIER>A &amp; B</SUPPLIER><CUSTOMER>Test</CUSTOMER><ISSUE_DATE>2026-12-02</ISSUE_DATE><PAYABLE_AMOUNT currencyID="TRY">92.50</PAYABLE_AMOUNT></HEADER><CONTENT>private-content</CONTENT></INVOICE></GetInvoiceResponse>';
test("EDM read-only invoice query validates dates and parses header without content",()=>{
  assert.equal(invoiceSearch({direction:"IN",start:"2026-02-30",end:"2026-03-01",archive:false}),null);
  assert.equal(invoiceSearch({direction:"SEND",start:"2026-12-01",end:"2026-12-02",archive:false}),null);
  assert.equal(parseInvoiceHeaders(invoiceXml).rows[0].currency,"TRY");
  assert.equal(parseInvoiceHeaders('<GetInvoiceResponse/>').rows.length,0);
  assert.throws(()=>parseInvoiceHeaders(invoiceXml.replace('UUID="4A7D2053-FBE3-4E06-821E-B816DA575E43"','UUID="invalid"')));
});
const documentUuid="4a7d2053-fbe3-4e06-821e-b816da575e43";
const pdfFixture=Buffer.from("%PDF-1.4\n%%EOF");
const xmlFixture=Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"></Invoice>');
const documentResponse=(data:Buffer,uuid=documentUuid)=>'<GetInvoiceResponse><INVOICE UUID="'+uuid+'"><HEADER></HEADER><CONTENT>'+data.toString("base64")+'</CONTENT></INVOICE></GetInvoiceResponse>';
test("EDM validates attachment format and exact invoice identity",()=>{
  assert.equal(documentQuery({uuid:documentUuid,direction:"OUT",format:"HTML"}),null);
  assert.equal(documentQuery({uuid:"bad",direction:"OUT",format:"PDF"}),null);
  assert.deepEqual(parseInvoiceDocument(documentResponse(pdfFixture),documentUuid,"PDF"),pdfFixture);
  assert.deepEqual(parseInvoiceDocument(documentResponse(xmlFixture),documentUuid,"XML"),xmlFixture);
  assert.deepEqual(parseInvoiceDocument(documentResponse(pdfFixture,documentUuid.toUpperCase()),documentUuid,"PDF"),pdfFixture);
  assert.equal(documentQuery({uuid:documentUuid.toUpperCase(),number:"TST2026000000001",archive:false,direction:"OUT",format:"PDF"})?.uuid,documentUuid.toUpperCase());
  assert.throws(()=>parseInvoiceDocument(documentResponse(Buffer.alloc(0)),documentUuid,"PDF"),e=>(e as {documentReason?:string}).documentReason==="CONTENT_EMPTY");
  assert.throws(()=>parseInvoiceDocument(documentResponse(Buffer.from([0x50,0x4b,3,4])),documentUuid,"PDF"),e=>(e as {documentReason?:string}).documentReason==="CONTENT_ZIP");
  assert.throws(()=>parseInvoiceDocument(documentResponse(pdfFixture,"00000000-0000-0000-0000-000000000000"),documentUuid,"PDF"));
  assert.throws(()=>parseInvoiceDocument(documentResponse(Buffer.from("<html>error</html>")),documentUuid,"PDF"));
  assert.throws(()=>parseInvoiceDocument(documentResponse(Buffer.from("<!DOCTYPE Invoice><Invoice/>")),documentUuid,"XML"));
});
test("EDM WSDL selects complete SOAP 1.1 actions only",()=>{
  assert.deepEqual(readSoap11Actions(wsdl),{Login:"urn:edm:Login",CheckCounter:"urn:edm:CheckCounter",Logout:"urn:edm:Logout",GetInvoice:"urn:edm:GetInvoice",CheckUser:"urn:edm:CheckUser",GetTurmob:"urn:edm:GetTurmob"});
  assert.equal(readSoap11Actions(wsdl.replace("urn:edm:Login","bad action")),null);
  assert.equal(readSoap11Actions("<html>Unavailable</html>"),null);
});

test("EDM test-only route protects credentials, checks session and zero counter, and logs out", async (t) => {
  const priorUser = process.env.EDM_TEST_USERNAME;
  const priorPassword = process.env.EDM_TEST_PASSWORD;
  const priorPrefix = process.env.EDM_TEST_SOAP_ACTION_PREFIX;
  const priorMode=process.env.EDM_MODE;
  const priorProdUser=process.env.EDM_PROD_USERNAME,priorProdPassword=process.env.EDM_PROD_PASSWORD;
  delete process.env.EDM_MODE;
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  let rejectLogin = false;
  let metadataAvailable = true;
  let rejectNetwork = false;
  let invoiceFault: string | undefined;
  process.env.EDM_TEST_USERNAME = "demo&test";
  process.env.EDM_TEST_PASSWORD = "not-a-real-password<";
  delete process.env.EDM_TEST_SOAP_ACTION_PREFIX;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    if (options.method==="GET") {
      assert.equal(url,"https://test.edmbilisim.com.tr/EFaturaEDM21ea/EFaturaEDM.svc?singleWsdl");
      assert.equal(options.body,undefined);
      return new Response(metadataAvailable?wsdl:"<html>Unavailable</html>");
    }
    assert.equal(url, "https://test.edmbilisim.com.tr/EFaturaEDM21ea/EFaturaEDM.svc");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    const action = new Headers(options.headers).get("SOAPAction") || "";
    const body = String(options.body);
    assert.ok(body.includes("<CHANNEL_NAME>TEST</CHANNEL_NAME>"));
    if (action.endsWith('/Login"') || action==='"urn:edm:Login"') {
      calls.push("Login");
      assert.ok(body.includes("demo&amp;test"));
      assert.ok(body.includes("not-a-real-password&lt;"));
      if (rejectNetwork) throw Object.assign(new TypeError("fetch failed"),{cause:{code:"ENOTFOUND"}});
      if (rejectLogin) return new Response("<s:Fault>private information<ERROR_CODE>17</ERROR_CODE></s:Fault>", {status:500});
      assert.equal(action,metadataAvailable?'"urn:edm:Login"':'"http://tempuri.org/EFaturaEDMPort/Login"');
      return new Response('<LoginResponse xmlns="http://tempuri.org/"><SESSION_ID xmlns="">test-session-id</SESSION_ID></LoginResponse>');
    }
    assert.ok(body.includes("<SESSION_ID>test-session-id</SESSION_ID>"));
    if (action.endsWith('/CheckCounter"') || action==='"urn:edm:CheckCounter"') {
      calls.push("CheckCounter");
      return new Response('<CheckCounterResponse xmlns="http://tempuri.org/"><COUNTER_LEFT xmlns="">0</COUNTER_LEFT></CheckCounterResponse>');
    }
    if(action==='"urn:edm:GetTurmob"'){
      calls.push("GetTurmob");
      assert.ok(body.includes('<VKN xmlns="">1234567890</VKN>'));
      return new Response('<GetTurmobResponse><REQUEST_RETURN><RETURN_CODE>0</RETURN_CODE></REQUEST_RETURN><TEST_RESULT><TEST_TITLE>private test value</TEST_TITLE><TEST_ADDRESS>private test address</TEST_ADDRESS></TEST_RESULT></GetTurmobResponse>');
    }
    if(action==='"urn:edm:CheckUser"'){
      calls.push("CheckUser");
      assert.ok(body.includes('<USER xmlns=""><IDENTIFIER>1234567890</IDENTIFIER></USER>'));
      return new Response('<CheckUserResponse><USER><IDENTIFIER>1234567890</IDENTIFIER><ALIAS>urn:mail:test@example.invalid</ALIAS><TITLE>Test</TITLE><UNIT>PK</UNIT></USER></CheckUserResponse>');
    }
    if(action==='"urn:edm:GetInvoice"'){
      calls.push("GetInvoice");
      if(body.includes('<HEADER_ONLY xmlns="">N</HEADER_ONLY>')){
        assert.ok(body.includes("<ID>TST2026000000001</ID>")||body.includes("<UUID>"+documentUuid+"</UUID>"));
        assert.ok(body.includes("<LIMIT>1</LIMIT>"));
        assert.ok(body.includes("<DIRECTION>OUT-EARCHIVE</DIRECTION>"));
        assert.ok(body.includes("<READ_INCLUDED>true</READ_INCLUDED>"));
        assert.ok(body.includes("<ISARCHIVED>false</ISARCHIVED>"));
        const pdf=body.includes('<INVOICE_CONTENT_TYPE xmlns="">PDF</INVOICE_CONTENT_TYPE>');
        return new Response(documentResponse(pdf?pdfFixture:xmlFixture));
      }
      assert.ok(body.includes("<READ_INCLUDED>true</READ_INCLUDED>"));
      assert.ok(body.includes("<HEADER_ONLY xmlns=\"\">Y</HEADER_ONLY>"));
      assert.ok(body.includes("<DIRECTION>IN</DIRECTION>"));
      assert.ok(body.includes("<LIMIT>100</LIMIT><READ_INCLUDED>true</READ_INCLUDED><DIRECTION>IN</DIRECTION><CR_START_DATE>2026-12-01T00:00:00+03:00</CR_START_DATE><CR_END_DATE>2026-12-15T23:59:59.999+03:00</CR_END_DATE><ISARCHIVED>false</ISARCHIVED>"));
      if(invoiceFault)return new Response(invoiceFault,{status:500});
      assert.ok(!body.includes("MarkInvoice"));
      return new Response(invoiceXml);
    }
    assert.ok(action.endsWith('/Logout"') || action==='"urn:edm:Logout"');
    calls.push("Logout");
    return new Response('<LogoutResponse xmlns="http://tempuri.org/"><REQUEST_RETURN><RETURN_CODE>0</RETURN_CODE></REQUEST_RETURN></LogoutResponse>');
  });
  const start = async () => {
    const app = express();
    app.use(express.json());
    registerEdmRoutes(app, (req, res, next) => {
      if (req.headers["x-test-admin"] !== "yes") { res.sendStatus(403); return; }
      next();
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    return "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  };
  const authorized = { "x-test-admin": "yes" };
  try {
    let base = await start();
    assert.equal((await realFetch(base + "/api/admin/edm/status")).status,403);
    assert.equal((await realFetch(base + "/api/admin/edm/test",{method:"POST"})).status,403);
    assert.deepEqual(calls, []);
    const status = await realFetch(base+"/api/admin/edm/status",{headers:authorized});
    assert.deepEqual(await status.json(),{configured:true,mode:"test",sendingEnabled:false,turmobTestConfigured:true,turmobLiveEnabled:false});
    const result = await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized});
    assert.equal(result.status,200);
    const data = await result.json();
    assert.equal(data.connected,true);
    assert.equal(data.counter,0);
    assert.equal(data.mode,"test");
    assert.ok(!JSON.stringify(data).includes("test-session-id"));
    assert.deepEqual(calls, ["Login","CheckCounter","Logout"]);
    assert.equal((await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized})).status,429);
    base=await start();
    rejectLogin=true;
    const failure=await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized});
    assert.equal(failure.status,502);
    const details=await failure.json();
    assert.equal(details.code,"SOAP_FAULT");
    assert.equal(details.contractSource,"wsdl");
    assert.ok(details.error.includes("HTTP 500"));
    assert.ok(details.error.includes("EDM 17"));
    assert.ok(!JSON.stringify(details).includes("private information"));
    base=await start();
    rejectLogin=false; metadataAvailable=false; rejectNetwork=true;
    const network=await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized});
    const networkDetails=await network.json();
    assert.equal(network.status,502);assert.equal(networkDetails.code,"DNS");assert.equal(networkDetails.contractSource,"default");
    base=await start();
    metadataAvailable=true;rejectNetwork=false;
    const search={direction:"IN",start:"2026-12-01",end:"2026-12-15",archive:false};
    const options={method:"POST",headers:{...authorized,"Content-Type":"application/json"},body:JSON.stringify(search)};
    assert.equal((await realFetch(base+"/api/admin/edm/invoices",{...options,headers:{"Content-Type":"application/json"}})).status,403);
    assert.equal((await realFetch(base+"/api/admin/edm/invoices",{...options,body:JSON.stringify({...search,end:"2027-01-30"})})).status,400);
    const invoices=await realFetch(base+"/api/admin/edm/invoices",options);
    assert.equal(invoices.status,200);
    const listed=await invoices.json();
    assert.equal(listed.rows.length,1);assert.equal(listed.rows[0].supplier,"A & B");assert.equal(listed.rows[0].amount,"92.50");
    assert.ok(!JSON.stringify(listed).includes("private-content"));
    assert.deepEqual(calls.slice(-3),["Login","GetInvoice","Logout"]);
    base=await start();
    invoiceFault="<s:Fault><faultstring>Fatura bulunamadı</faultstring><detail><RequestFault><ERROR_CODE>0</ERROR_CODE><ERROR_SHORT_DES>11017: Fatura bulunamadı</ERROR_SHORT_DES></RequestFault></detail></s:Fault>";
    const empty=await realFetch(base+"/api/admin/edm/invoices",options);
    assert.equal(empty.status,200);assert.deepEqual((await empty.json()).rows,[]);
    base=await start();
    invoiceFault="<s:Fault><detail><RequestFault><ERROR_CODE>0</ERROR_CODE><ERROR_SHORT_DES>11014: private information</ERROR_SHORT_DES></RequestFault></detail></s:Fault>";
    const bad=await realFetch(base+"/api/admin/edm/invoices",options);
    assert.equal(bad.status,502);const badDetails=await bad.json();assert.ok(badDetails.error.includes("11014"));assert.ok(!JSON.stringify(badDetails).includes("private information"));
    base=await start();
    const docOptions={method:"POST",headers:{...authorized,"Content-Type":"application/json"},body:JSON.stringify({uuid:documentUuid,number:"TST2026000000001",archive:false,direction:"OUT-EARCHIVE",format:"PDF"})};
    assert.equal((await realFetch(base+"/api/admin/edm/document",{...docOptions,headers:{"Content-Type":"application/json"}})).status,403);
    assert.equal((await realFetch(base+"/api/admin/edm/document",{...docOptions,body:JSON.stringify({uuid:documentUuid,direction:"OUT-EARCHIVE",format:"HTML"})})).status,400);
    const pdf=await realFetch(base+"/api/admin/edm/document",docOptions);
    assert.equal(pdf.status,200);assert.equal(pdf.headers.get("content-type"),"application/pdf");
    assert.ok(pdf.headers.get("content-disposition")?.includes("attachment"));
    assert.deepEqual(Buffer.from(await pdf.arrayBuffer()),pdfFixture);
    base=await start();
    const xml=await realFetch(base+"/api/admin/edm/document",{...docOptions,body:JSON.stringify({uuid:documentUuid,archive:false,direction:"OUT-EARCHIVE",format:"XML"})});
    assert.equal(xml.status,200);assert.deepEqual(Buffer.from(await xml.arrayBuffer()),xmlFixture);
    base=await start();
    const lookup=await realFetch(base+"/api/admin/edm/check-user",{method:"POST",headers:{...authorized,"Content-Type":"application/json"},body:JSON.stringify({taxId:"1234567890",expectedMode:"test"})});
    assert.equal(lookup.status,200);assert.equal((await lookup.json()).mailboxes[0].alias,"urn:mail:test@example.invalid");
    process.env.EDM_MODE="production";delete process.env.EDM_PROD_USERNAME;delete process.env.EDM_PROD_PASSWORD;
    base=await start();
    assert.deepEqual(await (await realFetch(base+"/api/admin/edm/status",{headers:authorized})).json(),{configured:false,mode:"production",sendingEnabled:false,turmobTestConfigured:true,turmobLiveEnabled:false});
    assert.equal((await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized})).status,409);
    assert.equal((await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:{...authorized,"Content-Type":"application/json"},body:JSON.stringify({expectedMode:"production"})})).status,409);
    delete process.env.EDM_MODE;
    delete process.env.EDM_TEST_PASSWORD;
    base=await start();
    assert.equal((await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized})).status,409);
    assert.deepEqual(calls, ["Login","CheckCounter","Logout","Login","Login","Login","GetInvoice","Logout","Login","GetInvoice","Logout","Login","GetInvoice","Logout","Login","GetInvoice","Logout","Login","GetInvoice","Logout","Login","CheckUser","Logout"]);
    process.env.EDM_MODE="production";
    process.env.EDM_PROD_USERNAME="unused-production-user";process.env.EDM_PROD_PASSWORD="unused-production-password";
    process.env.EDM_TEST_PASSWORD="not-a-real-password<";
    base=await start();
    const turmobOptions={method:"POST",headers:{...authorized,"Content-Type":"application/json"},body:JSON.stringify({taxId:"1234567890",expectedMode:"test",confirmed:true})};
    assert.equal((await realFetch(base+"/api/admin/edm/turmob/test",{...turmobOptions,headers:{"Content-Type":"application/json"}})).status,403);
    assert.equal((await realFetch(base+"/api/admin/edm/turmob/test",{...turmobOptions,body:JSON.stringify({taxId:"1234567890",expectedMode:"production",confirmed:true})})).status,400);
    assert.equal((await realFetch(base+"/api/admin/edm/turmob/test",{...turmobOptions,body:JSON.stringify({taxId:"1234567890",expectedMode:"test",confirmed:false})})).status,400);
    assert.equal((await realFetch(base+"/api/admin/edm/turmob/lookup",{...turmobOptions,body:JSON.stringify({taxId:"1234567890",expectedMode:"production",confirmed:false})})).status,400);
    assert.equal((await realFetch(base+"/api/admin/edm/turmob/lookup",{...turmobOptions,headers:{"Content-Type":"application/json"}})).status,403);
    const probe=await realFetch(base+"/api/admin/edm/turmob/test",turmobOptions);
    assert.equal(probe.status,200);
    const probeData=await probe.json();assert.equal(probeData.mode,"test");assert.equal(probeData.verified,false);assert.ok(probeData.fields.includes("TEST_TITLE"));assert.ok(!JSON.stringify(probeData).includes("private test"));
    assert.deepEqual(calls.slice(-3),["Login","GetTurmob","Logout"]);
    assert.equal((await realFetch(base+"/api/admin/edm/turmob/test",turmobOptions)).status,429);
  } finally {
    if (priorUser===undefined) delete process.env.EDM_TEST_USERNAME; else process.env.EDM_TEST_USERNAME=priorUser;
    if (priorPassword===undefined) delete process.env.EDM_TEST_PASSWORD; else process.env.EDM_TEST_PASSWORD=priorPassword;
    if (priorPrefix===undefined) delete process.env.EDM_TEST_SOAP_ACTION_PREFIX; else process.env.EDM_TEST_SOAP_ACTION_PREFIX=priorPrefix;
    for(const [key,val] of [["EDM_MODE",priorMode],["EDM_PROD_USERNAME",priorProdUser],["EDM_PROD_PASSWORD",priorProdPassword]] as const){if(val===undefined)delete process.env[key];else process.env[key]=val;}
  }
});


test("Official invoice preparation validates input and separates environments",()=>{
 const draft={mode:"test",requestId:"4a7d2053-fbe3-4e06-821e-b816da575e43",recipient:{name:"Test Ltd",taxId:"1234567890",taxOffice:"",city:"İstanbul",district:"Fatih",address:"Test adresi"},profile:"EARSIVFATURA",lines:[{name:"Test ürün",quantity:1,unitMinor:10000,vat:20}],note:"Test"};
 assert.equal(draftSchema.safeParse(draft).success,true);
 assert.equal(draftSchema.safeParse({...draft,mode:"unknown"}).success,false);
 assert.equal(draftSchema.safeParse({...draft,lines:[{...draft.lines[0],quantity:-1}]}).success,false);
 assert.equal(draftSchema.safeParse({...draft,lines:[{...draft.lines[0],unitMinor:1.5}]}).success,false);
});

test("B2B order billing preserves gross cents and refuses unresolved financial differences",()=>{
  const row={order_number:"B2B-TEST",payment_status:"SUCCESS",status:"processing",total_amount:"120.00",billing_details:{taxNumber:"1234567890",companyName:"Test",city:"İstanbul",district:"Fatih",addressLine:"Test adresi"},items:[{name:"Test ürün",quantity:2,total:"120.00"}]};
  const source=orderDraftSource(row);
  assert.deepEqual(source.reasons,[]);assert.equal(source.totalMinor,12000);assert.equal(source.lines[0].quantity,2);
  assert.equal(netUnitFromGross(12000,2,20),5000);
  assert.equal(netUnitFromGross(12000,2,0),null);
  assert.equal(netUnitFromGross(12001,2,20),null);
  assert.ok(orderDraftSource({...row,total_amount:"115.20"}).reasons.length);
  assert.ok(orderDraftSource({...row,payment_status:"pending"}).reasons.length);
  assert.equal(paid({...row,payment_status:"bank_confirmed"}),true);
  for(const status of ["initialized","initializing","pending","customer_reported_paid","FAILURE",null])assert.equal(paid({...row,payment_status:status}),false);
  for(const status of ["cancelled","refund_pending","returned","payment_failed"])assert.equal(paid({...row,status}),false);
  assert.match(paidOrderSql,/payment_status IN \('SUCCESS','bank_confirmed'\)/);
  assert.match(paidOrderSql,/!~\*/);
  assert.ok(orderDraftSource({...row,status:"cancelled"}).reasons.length);
  assert.ok(orderDraftSource({...row,items:[{...row.items[0],supplierId:42}]}).reasons.length);
  assert.ok(orderDraftSource({...row,billing_details:{...row.billing_details,taxNumber:"123456789012"}}).reasons.length);
});

test("Stored EFT discount reconciles order and multi-koli VAT at line precision",()=>{
  const row={order_number:"B2B-TEST",payment_status:"bank_confirmed",payment_method:"bank_transfer",status:"processing",total_amount:"6537.60",billing_details:{taxNumber:"1234567890",companyName:"Test",city:"İstanbul",district:"Fatih",addressLine:"Test adresi"},items:[{name:"A",quantity:1,total:"1800.00"},{name:"B",quantity:6,total:"5010.00"}],checkout_trace:{bankTransferDiscount:{rate:4,subtotal:6810,discountAmount:272.4,total:6537.6}}};
  const source=orderDraftSource(row);
  assert.deepEqual(source.reasons,[]);assert.equal(source.discountMinor,27240);
  const t=calculateB2BInvoice(source.lines,[20,20],source.discountMinor,source.totalMinor);
  assert.ok(t);assert.equal(t.netBeforeMinor,567500);assert.equal(t.discountNetMinor,22700);
  assert.equal(t.netMinor,544800);assert.equal(t.taxMinor,108960);assert.equal(t.totalMinor,653760);
  assert.equal(t.lines[1].unitPrice,"695.83333333");
  assert.ok(orderDraftSource({...row,checkout_trace:{}}).reasons.length);
  assert.ok(orderDraftSource({...row,payment_method:"card"}).reasons.length);
  assert.ok(orderDraftSource({...row,checkout_trace:{bankTransferDiscount:{...row.checkout_trace.bankTransferDiscount,discountAmount:1}}}).reasons.length);
  const noDiscount=calculateB2BInvoice([{name:"B",quantity:6,grossMinor:501000}],[20],0,501000);
  assert.ok(noDiscount);assert.equal(noDiscount.netMinor,417500);assert.equal(noDiscount.taxMinor,83500);
  assert.equal(calculateB2BInvoice(source.lines,[20,20],0,653760),null);
  const mixed=calculateB2BInvoice([{name:"A",quantity:1,grossMinor:12000},{name:"B",quantity:1,grossMinor:11000}],[20,10],920,22080);
  assert.ok(mixed);assert.equal(mixed.netMinor,19200);assert.equal(mixed.taxMinor,2880);
});


test("Saved B2B drafts move from pending to documents without becoming issued invoices",async()=>{
  const {PGlite}=await import("@electric-sql/pglite");
  const db=new PGlite();
  const priorMode=process.env.EDM_MODE;
  process.env.EDM_MODE="production";
  const app=express();
  const fakePool={query:async(sql:string,params?:any[])=>{
    // The test pre-creates the tables; execute all route SELECTs in PostgreSQL.
    if(/^\s*(CREATE TABLE|DO \$order_schema\$)/.test(sql))return {rows:[]};
    return db.query(sql,params);
  }};
  registerOfficialDraftRoutes(app,(_req,_res,next)=>next(),fakePool as any);
  const server=app.listen(0,"127.0.0.1");
  try{
    await new Promise<void>((resolve,reject)=>{server.once("listening",resolve);server.once("error",reject);});
    await db.exec("CREATE TABLE users(id int,role text,company_name text); CREATE TABLE b2b_orders(id text,order_number text,created_at timestamptz,user_id int,total_amount numeric,status text,payment_status text,items jsonb,billing_details jsonb,payment_method text,checkout_trace jsonb); CREATE TABLE edm_official_drafts(id uuid,payload jsonb,total_minor bigint,created_at timestamptz); CREATE TABLE b2b_invoices(id bigint,user_id int,order_number text,invoice_number text,total_amount numeric,created_at timestamptz); CREATE TABLE b2b_invoice_documents(invoice_id bigint,order_id text); CREATE TABLE edm_b2b_official_links(order_id text primary key,draft_id uuid unique,uuid uuid unique,invoice_number text,archive boolean,pdf bytea,linked_at timestamptz); CREATE TABLE edm_b2b_send_attempts(order_id text primary key,draft_id uuid unique,uuid uuid unique,state text,invoice_number text,provider_status text,created_at timestamptz); INSERT INTO users VALUES(1,'b2b_customer','Test'),(2,'admin','Other'); INSERT INTO b2b_orders(id,order_number,created_at,user_id,total_amount,status,payment_status,items,billing_details) VALUES('pending','P',now(),1,120,'processing','SUCCESS','[]','{}'),('draft','D',now(),1,120,'processing','bank_confirmed','[]','{}'),('issued','I',now(),1,120,'processing','SUCCESS','[]','{}'),('unpaid','U',now(),1,120,'processing','initialized','[]','{}'),('other','O',now(),2,120,'processing','SUCCESS','[]','{}');");
    const payload={mode:"production",orderId:"draft",orderNumber:"D",recipient:{name:"Saved customer",taxId:"1234567890",taxOffice:"",city:"İstanbul",district:"Fatih",address:"Test adresi"},profile:"EARSIVFATURA",lines:[{name:"Saved product",quantity:1,unitMinor:10000,vat:20}]};
    await db.query("INSERT INTO edm_official_drafts VALUES($1,$2,12000,now())",["4a7d2053-fbe3-4e06-821e-b816da575e43",JSON.stringify(payload)]);
    await db.query("INSERT INTO edm_official_drafts VALUES($1,$2,12000,now())",["4a7d2053-fbe3-4e06-821e-b816da575e44",JSON.stringify({...payload,orderId:"issued"})]);
    await db.exec("INSERT INTO b2b_invoices VALUES(1,1,'I','TEST2026000000001',120,now());");
    const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/admin/edm/b2b-orders";
    const get=async(path:string)=>{const r=await fetch(base+path);assert.equal(r.status,200);return r.json();};
    assert.deepEqual((await get("?tab=pending")).rows.map((r:any)=>r.id),["pending"]);
    const documents=(await get("?tab=issued")).rows;
    assert.equal(documents.length,2);
    const draft=documents.find((r:any)=>r.id==="draft"),issued=documents.find((r:any)=>r.id==="issued");
    assert.equal(draft.document_state,"draft");assert.equal(draft.invoice_number,null);assert.ok(draft.draft_id);
    assert.equal(issued.document_state,"recorded");assert.equal(issued.draft_id,null);
    const detail=await get("/draft");assert.equal(detail.lines[0].name,"Saved product");assert.equal(detail.totalMinor,12000);
    await db.exec("UPDATE b2b_orders SET status='cancelled' WHERE id='draft'");
    assert.equal((await get("/draft")).draft.id,draft.draft_id);
    const officialUuid="4a7d2053-fbe3-4e06-821e-b816da575e45";
    const disabled=await fetch(base+"/draft/send",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirmed:true})});assert.equal(disabled.status,409);
    await db.query("INSERT INTO edm_b2b_send_attempts VALUES($1,$2,$3,'unknown',null,null,now())",["draft",draft.draft_id,officialUuid]);
    const submitted=(await get("?tab=issued")).rows.find((r:any)=>r.id==="draft");assert.equal(submitted.document_state,"submitted");assert.equal(submitted.send_uuid,officialUuid);
    assert.equal((await get("/draft")).submission.uuid,officialUuid);
    await db.query("INSERT INTO edm_b2b_official_links VALUES($1,$2,$3,$4,false,$5,now())",["draft",draft.draft_id,officialUuid,"TEST2026000000002",Buffer.from("%PDF-test")]);
    const official=(await get("?tab=issued")).rows.find((r:any)=>r.id==="draft");
    assert.equal(official.document_state,"official");assert.equal(official.invoice_number,"TEST2026000000002");
    const pdf=await fetch(base+"/draft/official-pdf");assert.equal(pdf.status,200);assert.equal(pdf.headers.get("content-type"),"application/pdf");assert.equal(await pdf.text(),"%PDF-test");
  }finally{
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    await db.close();
    if(priorMode===undefined)delete process.env.EDM_MODE;else process.env.EDM_MODE=priorMode;
  }
});

test("GetTurmob probe only exposes structure, not taxpayer values",()=>{
 assert.deepEqual(turmobResponseFields("<GetTurmobResponse><EXAMPLE>private</EXAMPLE></GetTurmobResponse>"),["EXAMPLE"]);
 assert.throws(()=>turmobResponseFields("<!DOCTYPE x><GetTurmobResponse></GetTurmobResponse>"));
 assert.throws(()=>turmobResponseFields("<OtherResponse></OtherResponse>"));
});

test("Turmob preview only accepts one identity-matched result and separates addresses",()=>{
  const result='<GetTurmobResponse><MUKELLEF><durum>example</durum><durumKodu>sample</durumKodu><durumKodAciklamasi>Test açıklama</durumKodAciklamasi><sonuc><vkn>1234567890</vkn><tckn/><unvan>A &amp; B</unvan><vergiDairesiAdi>Test</vergiDairesiAdi><vergiDairesiKodu>123</vergiDairesiKodu><faalTerkDurumu>example</faalTerkDurumu><adresBilgileri><AdresBilgileri><ilAdi>İstanbul</ilAdi><ilceAdi>Fatih</ilceAdi><caddeSokak>Test</caddeSokak><disKapiNo>1</disKapiNo></AdresBilgileri><AdresBilgileri><ilAdi>Ankara</ilAdi><ilceAdi>Çankaya</ilceAdi><caddeSokak>Test2</caddeSokak></AdresBilgileri></adresBilgileri></sonuc></MUKELLEF></GetTurmobResponse>';
  const p=parseTurmobPreview(result,"1234567890");
  assert.equal(p.identityMatched,true);assert.equal(p.record?.name,"A & B");assert.equal(p.record?.addresses.length,2);assert.equal(p.record?.addresses[0].address,"Test No: 1");assert.equal(p.status.code,"sample");
  assert.equal(parseTurmobPreview(result,"9999999999").record,null);
  const wrong=parseTurmobPreview(result,"9999999999");assert.equal(wrong.diagnostics.reason,"different_identity");assert.equal(wrong.diagnostics.validLengthCount,1);assert.ok(!JSON.stringify(wrong).includes("1234567890"));
  const blank=parseTurmobPreview(result,"12345678901");assert.equal(blank.diagnostics.reason,"missing_identity");assert.equal(blank.diagnostics.otherFieldCount,1);
  assert.equal(parseTurmobPreview(result.replace("<tckn/>","<tckn>0</tckn>"),"12345678901").diagnostics.reason,"invalid_identity_format");
  assert.equal(parseTurmobPreview(result.replace("<tckn/>","<tckn><![CDATA[ 12345678901 ]]></tckn>"),"12345678901").identityMatched,true);
  const two=result.replace("</sonuc>","</sonuc><sonuc><tckn>12345678901</tckn></sonuc>");assert.equal(parseTurmobPreview(two,"12345678901").identityMatched,true);
  assert.equal(parseTurmobPreview(result.replace("</sonuc>","</sonuc><sonuc><vkn>1234567890</vkn></sonuc>"),"1234567890").record,null);
  assert.equal(parseTurmobPreview(result.replace("<tckn/>","<tckn>12345678901</tckn>"),"12345678901").identityMatched,true);
  assert.equal(parseTurmobPreview('<GetTurmobResponse><MUKELLEF><durumKodu>error</durumKodu></MUKELLEF></GetTurmobResponse>',"1234567890").identityMatched,false);
});

test("Only a successful exact EDM sale XML with order reference can be linked",()=>{
  const header={uuid:"4a7d2053-fbe3-4e06-821e-b816da575e45",number:"TST2026000000001",status:"SEND - SUCCEED",sender:"1234567890",receiver:"1234567891",profile:"EARSIVFATURA"};
  const expected={orderNumber:"CLK-TEST",taxId:header.receiver,profile:header.profile,totalMinor:653760};
  const xml='<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"><cbc:ProfileID>EARSIVFATURA</cbc:ProfileID><cbc:ID>'+header.number+'</cbc:ID><cbc:UUID>'+header.uuid+'</cbc:UUID><cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode><cbc:Note>B2B sipariş: CLK-TEST</cbc:Note><cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode><cac:AccountingSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="VKN">'+header.sender+'</cbc:ID></cac:PartyIdentification></cac:Party></cac:AccountingSupplierParty><cac:AccountingCustomerParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="VKN">'+header.receiver+'</cbc:ID></cac:PartyIdentification></cac:Party></cac:AccountingCustomerParty><cac:LegalMonetaryTotal><cbc:PayableAmount currencyID="TRY">6537.60</cbc:PayableAmount></cac:LegalMonetaryTotal></Invoice>';
  const v=(s=xml,h=header,e=expected)=>verifyB2BOfficialXml(Buffer.from(s),h,e);
  assert.equal(v(),true);
  assert.equal(v(xml,{...header,status:"LOAD - SUCCEED"}),false);
  assert.equal(v(xml,{...header,status:"SEND - PROCESSING"}),false);
  assert.equal(v(xml,{...header,receiver:"0000000000"}),false);
  assert.equal(v(xml.replace("6537.60","6537.61")),false);
  assert.equal(v(xml.replace("CLK-TEST","OTHER-ORDER")),false);
  assert.equal(v(xml.replace("SATIS","IADE")),false);
  assert.equal(v(xml.replace("TRY</cbc:DocumentCurrencyCode>","USD</cbc:DocumentCurrencyCode>")),false);
  assert.equal(v(xml,{...header,number:"TST2026000000002"}),false);
});

test("UBL sale uses a stable ETTN, exact VAT and discount and requires internet sale facts",()=>{
  const totals=calculateB2BInvoice([{name:"A & B",quantity:1,grossMinor:180000},{name:"B",quantity:6,grossMinor:501000}],[20,20],27240,653760);
  assert.ok(totals);
  const party={name:"Synthetic company",taxId:"1234567890",taxOffice:"Test",city:"İstanbul",district:"Fatih",address:"Test adresi"};
  const input={uuid:"4a7d2053-fbe3-4e06-821e-b816da575e45",date:"2026-12-16",time:"13:30:00",orderDate:"2026-12-08",orderNumber:"CLK-TEST",issuer:{party,alias:"urn:mail:test@example.invalid"},recipient:{...party,taxId:"1234567891"},profile:"EARSIVFATURA",totals,paymentMethod:"bank_transfer"};
  assert.throws(()=>buildB2BInvoiceUbl(input));
  const result=buildB2BInvoiceUbl({...input,internet:{paymentDate:"2026-12-08",shippingDate:"2026-12-16",carrierName:"Test taşıyıcı",carrierTaxId:"1234567890"}});
  assert.ok(result.xml.includes('<cbc:PayableAmount currencyID="TRY">6537.60</cbc:PayableAmount>'));
  assert.ok(result.xml.includes('<cbc:TaxExclusiveAmount currencyID="TRY">5448.00</cbc:TaxExclusiveAmount>'));
  assert.ok(result.xml.includes('<cbc:AllowanceTotalAmount currencyID="TRY">227.00</cbc:AllowanceTotalAmount>'));
  assert.ok(result.xml.includes("A &amp; B"));
  assert.ok(result.xml.includes("<cbc:ID>ABC2009123456789</cbc:ID>"));
  assert.ok(result.xml.includes("<cbc:UUID>"+input.uuid+"</cbc:UUID>"));
  assert.ok(result.internetHeader.startsWith('<INTERNETSALESDETAILS xmlns:edm="http://tempuri.org/"><edm:webAdresi>https://b2b.ecalisgan.com</edm:webAdresi>'));
  assert.ok(result.internetHeader.includes("<edm:odemeSekli>EFT/HAVALE</edm:odemeSekli>"));
  assert.ok(result.internetHeader.includes("<edm:odemeTarihi>2026-12-08</edm:odemeTarihi>"));
  assert.ok(result.internetHeader.includes("<edm:gonderimTarihi>2026-12-16</edm:gonderimTarihi>"));
  assert.ok(result.internetHeader.includes("<edm:vkn>1234567890</edm:vkn>"));
  const efatura=buildB2BInvoiceUbl({...input,profile:"TEMELFATURA"});
  assert.equal(efatura.internetHeader,"");
  assert.throws(()=>buildB2BInvoiceUbl({...input,profile:"TEMELFATURA",recipient:{...party,taxId:"12345678901"}}));
});


test("Cari billing fills only missing coherent address components for one matching tax identity",()=>{
 const p={tax_number:"1234567890",user_tax_number:"1234567890",link_count:"1",address:"",district:"",city:"İstanbul"};
 const b={taxNumber:"1234567890",addressLine:"Test sokak 1",district:"Fatih",city:"İstanbul"};
 assert.deepEqual(cariBillingAddress(p,b),{address:{address:"Test sokak 1",district:"Fatih",city:"İstanbul"},changed:true});
 assert.equal(cariBillingAddress({...p,city:"Ankara"},b).changed,false);
 assert.equal(cariBillingAddress({...p,link_count:"2"},b).changed,false);
 assert.equal(cariBillingAddress({...p,user_tax_number:"9999999999"},b).changed,false);
 assert.equal(cariBillingAddress(p,{...b,taxNumber:"9999999999"}).changed,false);
 assert.equal(cariBillingAddress(p,{...b,addressLine:""}).changed,false);
 assert.equal(cariBillingAddress({...p,address:"Manuel adres",district:"Fatih"},b).changed,false);
});
test("First approved order address is persisted in linked cari, and recipient comes from cari",async()=>{
 const {PGlite}=await import("@electric-sql/pglite");const db=new PGlite();
 try{
  await db.exec("CREATE TABLE dukkan_stores(id bigint,name text); CREATE TABLE users(id int,role text,is_active int,application_status text,company_name text,tax_number text); CREATE TABLE dukkan_parties(id bigint,store_id bigint,type text,name text,tax_number text,tax_office text,address text,city text,district text,shipping_address text,shipping_city text,shipping_district text); CREATE TABLE dukkan_b2b_party_links(store_id bigint,user_id int,party_id bigint); CREATE TABLE b2b_orders(id text,user_id int,order_number text,created_at timestamptz,status text,fulfillment_status text,payment_method text,payment_status text,billing_details jsonb,shipping_address jsonb,shipping_method text); INSERT INTO dukkan_stores VALUES(1,'Çalışkan Group'); INSERT INTO users VALUES(1,'b2b_customer',1,'approved','Test','1234567890'); INSERT INTO dukkan_parties VALUES(2,1,'customer','Cari unvan','1234567890','Cari vergi dairesi',null,null,null,null,null,null); INSERT INTO dukkan_b2b_party_links VALUES(1,1,2);");
  const add=async(id:string,date:string,status:string,payment:string,street:string)=>db.query("INSERT INTO b2b_orders(id,user_id,order_number,created_at,status,fulfillment_status,payment_method,payment_status,billing_details) VALUES($1,1,$1,$2,$3,'pending','bank_transfer',$4,$5)",[id,date,status,payment,JSON.stringify({companyName:"Sipariş unvanı",taxNumber:"1234567890",taxOffice:"Sipariş vergi dairesi",addressLine:street,city:"İstanbul",district:"Fatih"})]);
  await add("unpaid","2026-12-01","processing","initialized","Yanlış adres");
  await add("first","2026-12-02","paid","bank_confirmed","İlk adres");
  await add("latest","2026-12-03","shipped","bank_confirmed","Son adres");
  const adapter={query:(sql:string,args?:any[])=>db.query(sql,args)} as any;
  const preview=await resolveEdmCariRecipient(adapter,1,"1234567890");
  assert.equal(preview.recipient?.address,"İlk adres");assert.equal(preview.recipient?.name,"Cari unvan");assert.equal(preview.recipient?.taxOffice,"Cari vergi dairesi");
  assert.equal(preview.addressSource,"first");
  assert.equal((await db.query("SELECT address FROM dukkan_parties")).rows[0].address,null);
  assert.equal(await backfillB2BCariBillingAddresses(adapter,1),1);
  assert.equal((await db.query("SELECT address FROM dukkan_parties")).rows[0].address,"İlk adres");
  assert.equal(await backfillB2BCariBillingAddresses(adapter,1),0);
  await db.query("UPDATE b2b_orders SET shipping_method='cargo',shipping_address=$1 WHERE id='first'",[JSON.stringify({addressLine:"İlk sevk adresi",city:"Ankara",district:"Çankaya"})]);
  await db.query("UPDATE b2b_orders SET shipping_method='cargo',shipping_address=$1 WHERE id='latest'",[JSON.stringify({addressLine:"Son sevk adresi",city:"İzmir",district:"Konak"})]);
  assert.equal(await backfillShippingAddresses(adapter,1),1);
  const saved=(await db.query("SELECT address,shipping_address,shipping_city,shipping_district FROM dukkan_parties")).rows[0];
  assert.deepEqual(saved,{address:"İlk adres",shipping_address:"İlk sevk adresi",shipping_city:"Ankara",shipping_district:"Çankaya"});
  assert.equal(await backfillShippingAddresses(adapter,1),0);
  assert.equal((await resolveEdmCariRecipient(adapter,1,"9999999999")).recipient,null);
  await db.exec("UPDATE dukkan_parties SET address='Manuel adres'");
  assert.equal((await resolveEdmCariRecipient(adapter,1,"1234567890",true)).recipient?.address,"Manuel adres");
 }finally{await db.close();}
});

test("Separate shipping addresses preserve existing delivery and exclude pickup",()=>{
 const p={tax_number:"1234567890",user_tax_number:"1234567890",link_count:"1",address:"Fatura adresi",city:"İstanbul",district:"Fatih",shipping_address:null,shipping_city:null,shipping_district:null};
 const billing={taxNumber:"1234567890"},shipping={addressLine:"Sevk sokak",city:"Ankara",district:"Çankaya"};
 assert.deepEqual(cariShippingAddress(p,billing,shipping,"cargo"),{address:{address:"Sevk sokak",city:"Ankara",district:"Çankaya"},changed:true});
 assert.equal(cariShippingAddress(p,billing,shipping,"pickup").changed,false);
 assert.equal(cariShippingAddress({...p,shipping_address:"Mevcut sevk"},billing,shipping,"cargo").changed,false);
 assert.equal(cariShippingAddress(p,{taxNumber:"9999999999"},shipping,"cargo").changed,false);
});


test("Turmob supports namespaced and differently cased identity fields without mixing taxpayer rows",()=>{
  const wrap=(rows:string)=>'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><GetTurmobResponse><MUKELLEF><durumKodu>1000</durumKodu><sonuc>'+rows+'</sonuc></MUKELLEF></GetTurmobResponse></s:Body></s:Envelope>';
  const row='<a:row xmlns:a="urn:example"><a:VERGI_KIMLIK_NO>1234567890</a:VERGI_KIMLIK_NO><a:UNVAN>Matched company</a:UNVAN><a:VergiDairesi>Merkez</a:VergiDairesi><a:adresBilgileri><a:AdresBilgileri><a:IL_ADI>İstanbul</a:IL_ADI><a:ILCE_ADI>Fatih</a:ILCE_ADI><a:CADDE_SOKAK>Test</a:CADDE_SOKAK></a:AdresBilgileri></a:adresBilgileri></a:row>';
  const unrelated='<row><VKN>9999999999</VKN><UNVAN>Unrelated private company</UNVAN></row>';
  const p=parseTurmobPreview(wrap(row+unrelated),"1234567890");
  assert.equal(p.identityMatched,true);assert.equal(p.record?.name,"Matched company");assert.equal(p.record?.taxOffice,"Merkez");assert.equal(p.record?.addresses[0].city,"İstanbul");
  assert.ok(!JSON.stringify(p).includes("Unrelated private company"));
  assert.equal(parseTurmobPreview(wrap(row+row),"1234567890").diagnostics.reason,"multiple_matches");
  const noId=parseTurmobPreview(wrap("<row><UNVAN>Private company</UNVAN></row>"),"1234567890");
  assert.equal(noId.record,null);assert.equal(noId.status.code,"1000");assert.equal(noId.diagnostics.reason,"missing_identity");assert.ok(noId.diagnostics.resultFields.includes("UNVAN"));assert.ok(!JSON.stringify(noId).includes("Private company"));
  assert.equal(parseTurmobPreview(wrap("<row><VKN>9999999999</VKN><VERGI_NO>1234567890</VERGI_NO></row>"),"1234567890").diagnostics.reason,"conflicting_identity");
  assert.equal(parseTurmobPreview(wrap("<row><TC_KIMLIK_NO>12345678901</TC_KIMLIK_NO><AD>Test</AD><SOYAD>Kişi</SOYAD></row>"),"12345678901").record?.name,"Test Kişi");
  assert.equal(parseTurmobPreview(wrap("<row><VKN_TCKN>1234567890</VKN_TCKN><UNVAN>Test</UNVAN></row>"),"1234567890").identityMatched,true);
  assert.equal(parseTurmobPreview(wrap("<![CDATA[<row><VKN>1234567890</VKN><UNVAN>Inner XML</UNVAN></row>]]>"),"1234567890").record?.name,"Inner XML");
  assert.throws(()=>parseTurmobPreview(wrap("<row><VKN>1234567890</row>"),"1234567890"));
});

test("Outgoing lookup stays on the same UUID and stops on malformed or unrelated documents",async()=>{
  const uuid="4a7d2053-fbe3-4e06-821e-b816da575e43";
  const calls:string[]=[];
  const read=async(fields:string)=>{
    calls.push(fields);
    assert.ok(fields.includes("<UUID>"+uuid+"</UUID>"));
    return calls.length===4?'<GetInvoiceResponse><INVOICE UUID="'+uuid.toUpperCase()+'"></INVOICE></GetInvoiceResponse>':"<GetInvoiceResponse/>";
  };
  const found=await readOutgoingInvoice(read,uuid,"OUT-EARCHIVE",true,"XML",false,true);
  assert.equal(found.scope,"OUT");
  assert.equal(found.archived,false);
  assert.equal(calls.length,4);
  assert.equal(new Set(calls).size,4);
  for(const doc of ['<INVOICE UUID="other"></INVOICE>','<INVOICE UUID="bad"/>']){
    let n=0;
    await assert.rejects(readOutgoingInvoice(async()=>{n++;return doc;},uuid,"OUT-EINVOICE",false,"XML",false,true));
    assert.equal(n,1);
  }
  await assert.rejects(readOutgoingInvoice(async()=>"<GetInvoiceResponse/>",uuid,"OUT-EARCHIVE",false,"XML",false,true),{documentReason:"DOCUMENT_EMPTY"});
});

test("Check carrier identifiers and allowlist EDM warnings without personal values",()=>{
  assert.equal(validCarrierVkn("1111111111"),false);
  assert.equal(validCarrierVkn("1234567892"),false);
  assert.equal(validCarrierVkn("0123456789"),true);
  assert.equal(loadWarningFields("<ERROR_SHORT_DES>11047: VKN 1234567890 x@example.com</ERROR_SHORT_DES>"),"kimlik numarası");
  assert.equal(loadWarningFields("<faultstring>11047: private</faultstring>"),"");
});
