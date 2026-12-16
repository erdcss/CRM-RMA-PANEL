// Regression: all SOAP calls mocked; no external request or real invoice.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { transform } from "esbuild";
const source=await readFile(new URL("../server/edm.ts",import.meta.url),"utf8");
const {code}=await transform(source,{loader:"ts",format:"esm",target:"node20"});
const {sendProductionB2BInvoice}=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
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
      assert.ok(body.includes("<GENERATEINVOICEIDONLOAD xmlns=\"\">false</GENERATEINVOICEIDONLOAD>"));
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
