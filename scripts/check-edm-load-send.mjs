// Regression: all SOAP calls mocked; no external request or real invoice.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { transform } from "esbuild";
const source=await readFile(new URL("../server/edm.ts",import.meta.url),"utf8");
const {code}=await transform(source,{loader:"ts",format:"esm",target:"node20"});
const {sendProductionB2BInvoice,parseTurmobPreview,turmobResponseFields,registerEdmRoutes}=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
const uuid="11111111-2222-4333-8444-555555555555", wrong="11111111-2222-4333-8444-555555555556";
const sender="1234567890", receiver="9876543210";
const originalFetch=globalThis.fetch;
const keys=["EDM_MODE","EDM_B2B_SEND_ENABLED","EDM_PROD_USERNAME","EDM_PROD_PASSWORD","EDM_PROD_SOAP_ACTION_PREFIX"];
const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
Object.assign(process.env,{EDM_MODE:"production",EDM_B2B_SEND_ENABLED:"true",EDM_PROD_USERNAME:"mock",EDM_PROD_PASSWORD:"mock",EDM_PROD_SOAP_ACTION_PREFIX:"http://example.invalid/"});
const fixture={uuid,profile:"EARSIVFATURA",issuer:{party:{taxId:sender},alias:"urn:mail:test@example.invalid"},recipient:{taxId:receiver},xml:'<Invoice><cbc:PayableAmount currencyID="TRY">120.00</cbc:PayableAmount></Invoice>',internetHeader:""};
async function scenario(fail){
 const calls=[];
 globalThis.fetch=async(url,options)=>{
   assert.equal(options.method,"POST");
   const body=String(options.body);
   const op=body.match(/<(Login|Logout|CheckUser|LoadInvoice|GetInvoice|SendInvoice)Request /)?.[1];
   assert.ok(op);calls.push(op);
   const row=(id=uuid,header="",number="")=>'<INVOICE UUID="'+id+'"'+(number?' ID="'+number+'"':'')+'><HEADER>'+header+'</HEADER></INVOICE>';
   let response="";
   switch(op){
    case "Login":response="<SESSION_ID>mock-session</SESSION_ID>";break;
    case "CheckUser":break;
    case "LoadInvoice":
      // EDM v4.2.1: serial is assigned at load; INVOICE/@ID must not request a series.
      assert.ok(body.includes("<GENERATEINVOICEIDONLOAD xmlns=\"\">true</GENERATEINVOICEIDONLOAD>"));
      assert.ok(!/<INVOICE [^>]*\bID="/.test(body));
      assert.ok(body.includes("<CONTENT>"));
      response="<RETURN_CODE>0</RETURN_CODE>"+row(fail==="load-id"?wrong:uuid);break;
    case "GetInvoice":
      assert.ok(body.includes("<UUID>"+uuid+"</UUID>"));
      response=row(uuid,"<STATUS>"+(fail==="status"?"SEND - SUCCEED":"LOAD - SUCCEED")+"</STATUS><SENDER>"+sender+"</SENDER><RECEIVER>"+receiver+"</RECEIVER><PROFILEID>EARSIVFATURA</PROFILEID><PAYABLE_AMOUNT currencyID=\"TRY\">"+(fail==="amount"?"121.00":"120.00")+"</PAYABLE_AMOUNT>");break;
    case "SendInvoice":
      assert.ok(body.includes('UUID="'+uuid+'"'));assert.ok(!body.includes("<CONTENT"));
      response="<RETURN_CODE>0</RETURN_CODE>"+row(uuid,"<STATUS>PACKAGE - PROCESSING</STATUS>","ABC2026000000001");break;
    case "Logout":break;
   }
   return new Response("<"+op+"Response>"+response+"</"+op+"Response>");
 };
 if(fail){
   await assert.rejects(()=>sendProductionB2BInvoice(fixture,""));
   assert.ok(!calls.includes("SendInvoice"),"unverified draft must never be sent");
 }else{
   const result=await sendProductionB2BInvoice(fixture,"");
   assert.equal(result.uuid,uuid);assert.equal(result.number,"ABC2026000000001");
   assert.deepEqual(calls,["Login","CheckUser","LoadInvoice","GetInvoice","SendInvoice","Logout"]);
 }
}
try{for(const failure of [null,"load-id","status","amount"])await scenario(failure);console.log("EDM staged submission mock checks passed");}
finally{globalThis.fetch=originalFetch;for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}}


// Realistic WCF shape, Unicode names, attributed self-closing nodes, empty response
// and serialized result payloads. A transport-success code is not verification.
const turmobWrap=(payload)=>'<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" xmlns:i="http://www.w3.org/2001/XMLSchema-instance"><s:Body><GetTurmobResponse xmlns="http://tempuri.org/"><MUKELLEF xmlns=""><durum i:nil="true"/><durumKodu>1000</durumKodu><sonuc>'+payload+'</sonuc></MUKELLEF></GetTurmobResponse></s:Body></s:Envelope>';
// Production GetTurmobResponse -> MUKELLEF -> durum -> sonuc (boolean).
const edmRow=(flag,id="1234567890")=>'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><GetTurmobResponse xmlns="http://tempuri.org/"><MUKELLEF xmlns=""><durum><durumKodu>1000</durumKodu><durumKodAciklamasi>İşlem Başarılı.</durumKodAciklamasi><sonuc>'+flag+'</sonuc></durum><vkn>'+id+'</vkn><tckn>12345678901</tckn><ad>Test</ad><soyad>Kişi</soyad><vergiDairesiAdi>Merkez</vergiDairesiAdi><faalTerkDurumu>Faal</faalTerkDurumu><adresBilgileri><AdresBilgileri><caddeSokak>Test</caddeSokak><ilceAdi>Fatih</ilceAdi><ilAdi>İstanbul</ilAdi></AdresBilgileri></adresBilgileri><unvan>Örnek Firma</unvan></MUKELLEF></GetTurmobResponse></s:Body></s:Envelope>';
const liveShape=parseTurmobPreview(edmRow("true"),"1234567890");
assert.equal(liveShape.identityMatched,true);
assert.equal(liveShape.record?.name,"Örnek Firma");
assert.equal(liveShape.record?.taxOffice,"Merkez");
assert.equal(liveShape.record?.addresses[0].district,"Fatih");
assert.equal(liveShape.status.state,"Başarılı");
assert.equal(parseTurmobPreview(edmRow("1"),"12345678901").identityMatched,true);
for(const flag of ["false","0","unknown",""])assert.equal(parseTurmobPreview(edmRow(flag),"1234567890").record,null);
for(const id of ["9999999999",""]){
  const mismatch=parseTurmobPreview(edmRow("true",id),"1234567890");
  assert.equal(mismatch.record,null);assert.ok(!JSON.stringify(mismatch).includes("Örnek Firma"));
}
const matched=parseTurmobPreview(turmobWrap('<VERGİ_KİMLİK_NO>1234567890</VERGİ_KİMLİK_NO><ÜNVAN>A &amp; B</ÜNVAN><VERGİ_DAİRESİ>Merkez</VERGİ_DAİRESİ>'),"1234567890");
assert.equal(matched.record?.name,"A & B");assert.equal(matched.record?.taxOffice,"Merkez");
assert.equal(parseTurmobPreview('<GetTurmobResponse xmlns="http://tempuri.org/"/>',"1234567890").diagnostics.reason,"no_result");
assert.deepEqual(turmobResponseFields('<GetTurmobResponse xmlns="http://tempuri.org/"/>'),[]);
assert.equal(parseTurmobPreview(turmobWrap('<row VKN="1234567890"><UNVAN>Attributed</UNVAN></row>'),"1234567890").record?.name,"Attributed");
assert.equal(parseTurmobPreview(turmobWrap('<![CDATA[{"vkn":"1234567890","unvan":"JSON result","vergiDairesiAdi":"Merkez","adresBilgileri":[{"ilAdi":"İstanbul","ilceAdi":"Fatih","caddeSokak":"Test"}]}]]>'),"1234567890").record?.addresses[0].city,"İstanbul");
assert.equal(parseTurmobPreview(turmobWrap('<![CDATA[<row><VKN>1234567890</VKN><UNVAN>Inner XML</UNVAN></row>]]>'),"1234567890").record?.name,"Inner XML");
const missing=parseTurmobPreview(turmobWrap('<vkn i:nil="true"/><unvan>Private unrelated</unvan>'),"1234567890");
assert.equal(missing.identityMatched,false);assert.equal(missing.record,null);assert.ok(!JSON.stringify(missing).includes("Private unrelated"));
assert.equal(parseTurmobPreview(turmobWrap('<![CDATA[<broken]]>'),"1234567890").diagnostics.reason,"unreadable_result");
assert.equal(parseTurmobPreview(turmobWrap('<row><VKN>9999999999</VKN><UNVAN>Private other</UNVAN></row>'),"1234567890").record,null);
assert.throws(()=>parseTurmobPreview(turmobWrap('<row><VKN>1234567890</row>'),"1234567890"));
assert.throws(()=>parseTurmobPreview('<!DOCTYPE x><GetTurmobResponse/>',"1234567890"));
const savedFetch=globalThis.fetch;
const savedEnv=Object.fromEntries(["EDM_MODE","EDM_PROD_USERNAME","EDM_PROD_PASSWORD","EDM_PROD_SOAP_ACTION_PREFIX"].map(k=>[k,process.env[k]]));
try{
  Object.assign(process.env,{EDM_MODE:"production",EDM_PROD_USERNAME:"mock",EDM_PROD_PASSWORD:"mock",EDM_PROD_SOAP_ACTION_PREFIX:"http://example.invalid/"});
  const handlers=new Map();
  registerEdmRoutes({get(){},post(path,_admin,handler){handlers.set(path,handler);}},()=>{});
  const handler=handlers.get("/api/admin/edm/turmob/lookup");
  const calls=[];
  globalThis.fetch=async(_url,options)=>{
    const op=String(options.body).match(/<(Login|Logout|GetTurmob)Request /)?.[1];calls.push(op);
    return new Response(op==="GetTurmob"?edmRow("true"):"<"+op+"Response>"+(op==="Login"?"<SESSION_ID>mock</SESSION_ID>":"")+"</"+op+"Response>");
  };
  const query=async()=>{let result;const res={set(){return this;},status(code){this.httpStatus=code;return this;},json(data){result=data;return this;}};await handler({body:{taxId:"1234567890",expectedMode:"production",confirmed:true}},res);return result;};
  assert.equal((await query()).preview.record.name,"Örnek Firma");
  assert.equal((await query()).cached,true);
  assert.deepEqual(calls,["Login","GetTurmob","Logout"]);
  const handlers2=new Map();
  registerEdmRoutes({get(){},post(path,_admin,h){handlers2.set(path,h);}},()=>{});
  const handler2=handlers2.get("/api/admin/edm/turmob/lookup");
  calls.length=0;
  globalThis.fetch=async(_url,options)=>{
    const op=String(options.body).match(/<(Login|Logout|GetTurmob)Request /)?.[1];calls.push(op);
    return new Response(op==="GetTurmob"?'<GetTurmobResponse><sonuc><VKN></sonuc></GetTurmobResponse>':"<"+op+"Response>"+(op==="Login"?"<SESSION_ID>mock</SESSION_ID>":"")+"</"+op+"Response>");
  };
  const queryError=async()=>{let result;const res={set(){return this;},status(code){this.httpStatus=code;return this;},json(data){result=data;return this;}};await handler2({body:{taxId:"1234567890",expectedMode:"production",confirmed:true}},res);return {status:res.httpStatus,result};};
  const bad=await queryError();assert.equal(bad.status,502);assert.ok(bad.result.error.includes("TURMOB_XML_INVALID"));
  const cachedBad=await queryError();assert.equal(cachedBad.status,502);assert.equal(cachedBad.result.cached,true);
  assert.deepEqual(calls,["Login","GetTurmob","Logout"]);
}finally{
  globalThis.fetch=savedFetch;
  for(const [key,value] of Object.entries(savedEnv)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
}
console.log("EDM TÜRMOB parser and paid-request caching mock checks passed");
