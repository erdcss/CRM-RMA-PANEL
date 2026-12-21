import assert from "node:assert/strict";
import {test} from "node:test";
import {calculateB2BInvoice} from "../shared/edm-b2b-billing";
import {buildB2BInvoiceUbl} from "./edm-b2b-ubl";
import {validateB2BInvoiceXml,validateInternetSalesHeader} from "./edm-ubl-validate";
import {readSoapFault,sanitizeProviderText,loadWarningFields,sendProductionB2BInvoice,EdmB2BProviderError} from "./edm";
import {technicalDetail} from "./edm-official-drafts";

// All EDM traffic is mocked. No real LoadInvoice/SendInvoice and no real ETTN.
const uuid="11111111-2222-4333-8444-555555555555";
const issuer={party:{name:"Örnek Satıcı A.Ş.",taxId:"1234567890",taxOffice:"Merkez",city:"İstanbul",district:"Fatih",address:"Test Cd. No: 1"},alias:"urn:mail:defaultgb@example.invalid"};
const recipient={name:"Alıcı Ltd. Şti.",taxId:"9876543210",taxOffice:"Kadıköy",city:"İstanbul",district:"Kadıköy",address:"Alıcı Sk. No: 2"};
const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Istanbul"});
function build(profile="EARSIVFATURA",discount=0){
  const lines=[{name:"Ürün A",quantity:3,grossMinor:36000},{name:"Ürün B & C",quantity:2,grossMinor:22000}];
  const totals=calculateB2BInvoice(lines,[20,10],discount,58000-discount)!;
  assert.ok(totals);
  return buildB2BInvoiceUbl({uuid,date:today,time:"10:00:00",orderDate:today,orderNumber:"B2B-1001",issuer,recipient,profile,totals,paymentMethod:discount?"bank_transfer":"card",internet:profile==="EARSIVFATURA"?{paymentDate:today,shippingDate:today,carrierName:"Örnek Lojistik Ltd. Şti.",carrierTaxId:"9791320970"}:undefined});
}
const expected=(x:ReturnType<typeof build>)=>({uuid,profile:x.profile,senderTaxId:issuer.party.taxId,receiverTaxId:recipient.taxId,totalMinor:Number(x.xml.match(/<cbc:PayableAmount currencyID="TRY">([\d.]+)</)![1].replace(".","")),issueDate:today});

test("UBL Signature uses the GİB VKN_TCKN scheme",()=>{
  const x=build();
  assert.match(x.xml,/<cac:Signature><cbc:ID schemeID="VKN_TCKN">1234567890<\/cbc:ID>/);
  assert.doesNotMatch(x.xml,/<cac:Signature><cbc:ID schemeID="VKN">/);
});
test("generated e-Arşiv and e-Fatura XML pass local UBL-TR checks, with and without discount",()=>{
  for(const [profile,discount] of [["EARSIVFATURA",0],["EARSIVFATURA",2320],["TEMELFATURA",0]] as const){
    const x=build(profile,discount);
    const issues=validateB2BInvoiceXml(x.xml,expected(x),x.internetHeader);
    assert.deepEqual(issues.filter(i=>i.level==="error"),[],profile+" "+discount);
  }
});
test("validator rejects the former VKN signature scheme and other schematron violations",()=>{
  const x=build();
  const legacy=x.xml.replace('<cbc:ID schemeID="VKN_TCKN">','<cbc:ID schemeID="VKN">');
  assert.ok(validateB2BInvoiceXml(legacy,expected(x),x.internetHeader).some(i=>i.code==="SIGNATURE_SCHEME"));
  const order=x.xml.replace(/(<cbc:UUID>[^<]+<\/cbc:UUID>)(<cbc:IssueDate>[^<]+<\/cbc:IssueDate>)/,"$2$1");
  assert.ok(validateB2BInvoiceXml(order,expected(x),x.internetHeader).some(i=>i.code==="SCHEMA_ORDER"));
  const amount=x.xml.replace(/<cbc:PayableAmount currencyID="TRY">[\d.]+</,'<cbc:PayableAmount currencyID="TRY">1.00<');
  assert.ok(validateB2BInvoiceXml(amount,expected(x),x.internetHeader).some(i=>i.code==="MONETARY_PAYABLE"));
  const unit=x.xml.replace('unitCode="C62"','unitCode="KOLI"');
  assert.ok(validateB2BInvoiceXml(unit,expected(x),x.internetHeader).some(i=>i.code==="UNIT_CODE"));
  assert.ok(validateB2BInvoiceXml(x.xml,{...expected(x),receiverTaxId:"1111111111"},x.internetHeader).some(i=>i.code==="PARTY_TAX_MATCH"));
  assert.ok(validateB2BInvoiceXml("<!DOCTYPE x><Invoice/>",expected(x),"").some(i=>i.code==="XML_PARSE"));
});
test("internet sale header is checked for namespace, payment method, dates and carrier VKN",()=>{
  const x=build();
  assert.deepEqual(validateInternetSalesHeader(x.internetHeader,today),[]);
  assert.ok(validateInternetSalesHeader(x.internetHeader.replace("9791320970","9791320971"),today).some(i=>i.code==="INTERNET_CARRIER_VKN"));
  assert.ok(validateInternetSalesHeader(x.internetHeader.replace(/edm:webAdresi/g,"webAdresi"),today).some(i=>i.code==="INTERNET_ELEMENT"));
  assert.ok(validateInternetSalesHeader(x.internetHeader.replace(/EFT\/HAVALE|KREDIKARTI\/BANKAKARTI/,"NAKIT"),today).some(i=>i.code==="INTERNET_PAYMENT"));
  assert.ok(validateInternetSalesHeader("",today).some(i=>i.code==="INTERNET_MISSING"));
});
const warning="cac:Signature elemanı içerisindeki cbc:ID elemanının schemeID niteliği değeri 'VKN_TCKN' olmalıdır.";
const faults={
  wcf:`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultcode>s:Client</faultcode><faultstring xml:lang="tr-TR">11047 : UUID=${uuid} ID=ABC2009123456789 faturası yüklenemedi ${warning} Session ID : 5f2c9a1e-aaaa-4bbb-8ccc-0123456789ab</faultstring><detail><RequestFault xmlns="http://tempuri.org/" xmlns:i="http://www.w3.org/2001/XMLSchema-instance"><ERROR_CODE>0</ERROR_CODE><ERROR_SHORT_DES>11047</ERROR_SHORT_DES></RequestFault></detail></s:Fault></s:Body></s:Envelope>`,
  cdata:`<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultcode>soap:Server</faultcode><faultstring>11047</faultstring><detail><a:RequestFault xmlns:a="http://schemas.datacontract.org/2004/07/EDM"><a:ERROR_LONG_DES><![CDATA[UUID=${uuid} ID=ABC2009123456789 faturası yüklenemedi <uyari>${warning}</uyari> Session ID : abc]]></a:ERROR_LONG_DES></a:RequestFault></detail></soap:Fault></soap:Body></soap:Envelope>`,
  escaped:`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultcode>s:Client</faultcode><faultstring>11047 : faturası yüklenemedi &lt;Uyarilar&gt;${warning.replace(/'/g,"&apos;")}&lt;/Uyarilar&gt; Session ID : x1</faultstring></s:Fault></s:Body></s:Envelope>`,
  soap12:`<env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope"><env:Body><env:Fault><env:Code><env:Value>env:Receiver</env:Value></env:Code><env:Reason><env:Text xml:lang="tr">11047 - faturası yüklenemedi ${warning}</env:Text></env:Reason></env:Fault></env:Body></env:Envelope>`,
};
test("SOAP fault parser reads nested, prefixed, CDATA and entity-encoded EDM warnings",()=>{
  for(const [name,xml] of Object.entries(faults)){
    const f=readSoapFault(xml)!;
    assert.ok(f,name);
    assert.equal(f.codeFromText,"11047",name);
    assert.ok(f.warnings.some(w=>w.includes("VKN_TCKN")),name+": "+JSON.stringify(f.warnings));
    assert.ok(f.warnings.every(w=>!w.includes(uuid)&&!/Session/i.test(w)),name);
    assert.ok(loadWarningFields(xml).includes("imza"),name);
  }
  assert.equal(readSoapFault("<LoadInvoiceResponse/>"),null);
});
test("provider text sanitizer removes identifiers and session data",()=>{
  const out=sanitizeProviderText(`UUID=${uuid} alıcı 9876543210 TCKN 12345678901 urn:mail:pk@firma.com a@b.com.tr TR330006100519786457841326 Session ID : SECRET-123 ${"A".repeat(120)} tutar 1234.56`);
  for(const leaked of [uuid,"9876543210","12345678901","pk@firma.com","a@b.com.tr","TR330006100519786457841326","SECRET-123","AAAAAAAAAA"])assert.ok(!out.includes(leaked),leaked+" in "+out);
  assert.ok(out.includes("1234.56"));
});
test("LoadInvoice 11047 surfaces stage, code and sanitized warning without reaching SendInvoice",async()=>{
  const keys=["EDM_MODE","EDM_B2B_SEND_ENABLED","EDM_PROD_USERNAME","EDM_PROD_PASSWORD","EDM_PROD_SOAP_ACTION_PREFIX"] as const;
  const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  const original=globalThis.fetch;
  const calls:string[]=[];
  Object.assign(process.env,{EDM_MODE:"production",EDM_B2B_SEND_ENABLED:"true",EDM_PROD_USERNAME:"mock",EDM_PROD_PASSWORD:"mock",EDM_PROD_SOAP_ACTION_PREFIX:"http://example.invalid/"});
  globalThis.fetch=(async(_url:string,options:{body:string})=>{
    const op=String(options.body).match(/<(\w+)Request /)?.[1]||"";calls.push(op);
    if(op==="LoadInvoice")return new Response(faults.wcf,{status:500});
    return new Response("<"+op+"Response>"+(op==="Login"?"<SESSION_ID>mock</SESSION_ID>":"")+"</"+op+"Response>");
  }) as typeof fetch;
  try{
    const x=build();
    const error=await sendProductionB2BInvoice(x,"").then(()=>null,e=>e);
    assert.ok(error instanceof EdmB2BProviderError);
    assert.match(error.message,/\(SOAP_FAULT \/ LoadInvoice \/ configured \/ HTTP 500 \/ EDM 11047\)$/);
    assert.match(error.message,/imza/);
    assert.equal(error.operation,"LoadInvoice");
    assert.ok(error.detail?.includes("VKN_TCKN"));
    const t=technicalDetail(error);
    assert.equal(t.providerCode,"11047");assert.equal(t.sendInvoiceReached,false);assert.match(t.stage,/LoadInvoice/);
    assert.ok(!JSON.stringify(t).includes(uuid)&&!JSON.stringify(t).includes("5f2c9a1e"));
    assert.deepEqual(calls,["Login","CheckUser","LoadInvoice","Logout"]);
  }finally{
    globalThis.fetch=original;
    for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}
  }
});
test("11047 template text (UUID=, ID=ABC…, Session ID) is never classified as a warning",()=>{
  const bare=`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultcode>s:Client</faultcode><faultstring>11047 : UUID=${uuid} ID=ABC2009123456789 için faturası yüklenemedi  Session ID : abc-123</faultstring></s:Fault></s:Body></s:Envelope>`;
  assert.equal(loadWarningFields(bare),"");
  assert.deepEqual(readSoapFault(bare)!.warnings,[]);
  const series=bare.replace("yüklenemedi ","yüklenemedi Tanımlı fatura serisi bulunamadı. ");
  assert.equal(loadWarningFields(series),"fatura serisi");
  assert.ok(readSoapFault(series)!.warnings[0].includes("fatura serisi"));
});
test("LoadInvoice follows EDM v4.2.1: placeholder ID in UBL, serial generated at load, no INVOICE/@ID",async()=>{
  const keys=["EDM_MODE","EDM_B2B_SEND_ENABLED","EDM_PROD_USERNAME","EDM_PROD_PASSWORD","EDM_PROD_SOAP_ACTION_PREFIX"] as const;
  const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  const original=globalThis.fetch;
  let loadBody="";
  Object.assign(process.env,{EDM_MODE:"production",EDM_B2B_SEND_ENABLED:"true",EDM_PROD_USERNAME:"mock",EDM_PROD_PASSWORD:"mock",EDM_PROD_SOAP_ACTION_PREFIX:"http://example.invalid/"});
  globalThis.fetch=(async(_url:string,options:{body:string})=>{
    const op=String(options.body).match(/<(\w+)Request /)?.[1]||"";
    if(op==="LoadInvoice"){loadBody=String(options.body);return new Response(faults.wcf,{status:500});}
    return new Response("<"+op+"Response>"+(op==="Login"?"<SESSION_ID>mock</SESSION_ID>":"")+"</"+op+"Response>");
  }) as typeof fetch;
  try{
    await sendProductionB2BInvoice(build(),"").catch(()=>null);
    assert.match(loadBody,/<GENERATEINVOICEIDONLOAD xmlns="">true<\/GENERATEINVOICEIDONLOAD>/);
    assert.doesNotMatch(loadBody,/<INVOICE [^>]*\bID="/);
    assert.match(loadBody,new RegExp('<INVOICE TRXID="0" UUID="'+uuid+'"'));
    const content=Buffer.from(loadBody.match(/<CONTENT>([^<]+)<\/CONTENT>/)![1],"base64").toString("utf8");
    assert.match(content,/<cbc:ID>ABC2009123456789<\/cbc:ID>/);
  }finally{
    globalThis.fetch=original;
    for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}
  }
});
test("UBL root carries EDM's required namespaces and an empty UBLExtensions block first",()=>{
  const x=build();
  const root=x.xml.match(/<Invoice\b[^>]*>/)![0];
  for(const ns of ['xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"','xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"','xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"','xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"','xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"','xmlns:ds="http://www.w3.org/2000/09/xmldsig#"','xsi:schemaLocation="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2 UBL-Invoice-2.1.xsd"','xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"'])assert.ok(root.includes(ns),ns);
  assert.match(x.xml,/<Invoice\b[^>]*><ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent\/><\/ext:UBLExtension><\/ext:UBLExtensions><cbc:UBLVersionID>2\.1</);
  const missing=x.xml.replace("<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>","");
  assert.ok(validateB2BInvoiceXml(missing,expected(x),x.internetHeader).some(i=>i.code==="UBL_EXTENSIONS"));
  const noXades=x.xml.replace(' xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"',"");
  assert.ok(validateB2BInvoiceXml(noXades,expected(x),x.internetHeader).some(i=>i.code==="ROOT_NAMESPACE"));
});
