import type { Express, RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";

// Explicit production opt-in, separate credentials; never fall back to the shared test account.
const mode=()=>process.env.EDM_MODE==="production"?"production" as const:"test" as const;
const endpoint=(environment=mode())=>environment==="production"?"https://portal2.edmbilisim.com.tr/EFaturaEDM/EFaturaEDM.svc":"https://test.edmbilisim.com.tr/EFaturaEDM21ea/EFaturaEDM.svc";
const requiredOperations = ["Login", "CheckCounter", "Logout"] as const;
const operations = [...requiredOperations, "GetInvoice", "GetInvoiceStatus", "CheckUser", "GetTurmob", "LoadInvoice", "SendInvoice"] as const;
type Operation = typeof operations[number];
type Actions = Record<typeof requiredOperations[number], string> & {GetInvoice?: string;GetInvoiceStatus?:string;LoadInvoice?:string;CheckUser?:string;GetTurmob?:string;SendInvoice?:string};
type Contract = { actions: Actions; source: "wsdl" | "configured" | "default" };
type Diagnostic = "TIMEOUT" | "DNS" | "TLS" | "NETWORK" | "HTTP_AUTH" | "HTTP_ERROR" | "SOAP_ACTION" | "SOAP_FAULT" | "SOAP_FORMAT" | "EDM_REJECTED" | "NO_SESSION" | "UNKNOWN";
class EdmError extends Error {
  detail?: string;
  constructor(readonly code: Diagnostic, readonly operation: Operation, readonly status?: number, readonly providerCode?: string, readonly documentReason?: string) {
    super(code);
  }
}
// Turkish labels for the stage at which an EDM call failed.
export const edmStageLabels:Record<string,string>={Login:"EDM oturum açma (Login)",CheckUser:"Mükellef ve posta kutusu sorgusu (CheckUser)",LoadInvoice:"Taslak yükleme (LoadInvoice)",GetInvoice:"Yüklenen taslağın okunması (GetInvoice)",GetInvoiceStatus:"Belge durum sorgusu (GetInvoiceStatus)",SendInvoice:"Gönderim (SendInvoice)",Logout:"Oturum kapatma (Logout)",CheckCounter:"Kontör sorgusu (CheckCounter)",GetTurmob:"TÜRMOB sorgusu (GetTurmob)"};
// Provider text can hold identifiers. Keep only what helps an operator act:
// remove session IDs, ETTNs, VKN/TCKN, mailboxes, e-mail, IBAN and encoded content.
export function sanitizeProviderText(raw:string,limit=900){
  return raw
    .replace(/<!\[CDATA\[|\]\]>/g," ")
    .replace(/<[^<>]{0,400}>/g," ")
    .replace(/Session\s*ID\s*[:=]?\s*[^\s|,;)]*/gi," ")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,"[ETTN]")
    .replace(/urn:mail:[^\s|,;)<>"']+/gi,"[posta kutusu]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,"[e-posta]")
    .replace(/\bTR\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi,"[IBAN]")
    .replace(/(?<![\d.,])\d{10,11}(?![\d.,])/g,"[VKN/TCKN]")
    .replace(/[A-Za-z0-9+/]{80,}={0,2}/g,"[içerik]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g," ")
    .replace(/\s+/g," ").trim().slice(0,limit);
}
// Reads SOAP 1.1/1.2 and WCF RequestFault bodies at any depth, with any prefix
// or namespace. CDATA and entities are decoded. Returned texts stay in memory.
export function readSoapFault(xml:string){
  const wanted=new Set(["faultcode","faultstring","faultactor","text","error_code","error_short_des","error_long_des","error_description","message","exceptionmessage","description","return_code","innerexception"]);
  const fields:{name:string;text:string}[]=[];
  if(!/<(?:[\w.-]+:)?Fault\b/i.test(xml))return null;
  const fault=xml.match(/<((?:[\w.-]+:)?)Fault\b[^>]*>([\s\S]*?)<\/\1Fault\s*>/i)?.[0]||xml;
  let parsed=false;
  if(fault.length<=2_000_000&&!/<!DOCTYPE|<!ENTITY/i.test(fault)){
    try{
      const req=createRequire(import.meta.url.startsWith("data:")?resolve(process.cwd(),"package.json"):import.meta.url);
      const {parser}=req("sax") as {parser:(strict:boolean,options:Record<string,boolean>)=>TurmobSax};
      const p=parser(false,{lowercase:true,trim:false,normalize:false,xmlns:false});
      const stack:{name:string;text:string;leaf:boolean}[]=[];let count=0;
      p.onopentag=tag=>{if(++count>20000||stack.length>80)throw Error("limit");if(stack.length)stack[stack.length-1].leaf=false;stack.push({name:tag.name.split(":").pop()!.toLowerCase(),text:"",leaf:true});};
      p.ontext=p.oncdata=text=>{if(stack.length)stack[stack.length-1].text+=text;};
      p.onclosetag=()=>{const n=stack.pop();if(n&&n.leaf&&n.text.trim()&&(wanted.has(n.name)||stack.some(s=>s.name==="detail")))fields.push({name:n.name,text:n.text.slice(0,20000)});};
      p.ondoctype=()=>{throw Error("dtd");};
      p.onerror=()=>{throw Error("invalid");};
      p.write(fault).close();parsed=true;
    }catch{fields.length=0;}
  }
  if(!parsed){
    for(const name of wanted)for(const m of fault.matchAll(new RegExp("<(?:[\\w.-]+:)?"+name+"(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?"+name+"\\s*>","gi")))fields.push({name,text:decodeXml(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1"),20000)});
  }
  const texts=[...new Set(fields.map(f=>f.text.replace(/\s+/g," ").trim()).filter(Boolean))];
  // EDM 11047 template: "... yüklenemedi <uyarılar> Session ID : <oturum_id>".
  const rawWarnings=[...new Set(texts.map(t=>(t.match(/y[üu]klenemedi\s*[:.-]?\s*([\s\S]*?)(?:Session\s*ID\b|$)/i)?.[1]||"").trim()).filter(w=>w.length>1))];
  const warnings=rawWarnings.map(w=>sanitizeProviderText(w)).filter(w=>w.length>1);
  const codeFromText=texts.map(t=>t.match(/^\s*(?:\[\s*)?(1[01]\d{3})(?:\s*\]|[\s:;.-]|$)/)?.[1]||t.match(/(?:hata\s*kodu|error\s*code|kod)\s*[:=]?\s*(1[01]\d{3})\b/i)?.[1]).find(Boolean);
  return {texts,rawWarnings,fieldNames:[...new Set(fields.map(f=>f.name))],warnings:[...new Set(warnings)],codeFromText,summary:sanitizeProviderText(texts.join(" | "))};
}
const escapeXml = (value: string) => value.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
const getCredentials = (environment=mode()) => environment==="production"
  ? {username:process.env.EDM_PROD_USERNAME||"",password:process.env.EDM_PROD_PASSWORD||""}
  : {username:process.env.EDM_TEST_USERNAME||"",password:process.env.EDM_TEST_PASSWORD||""};
function value(xml: string, name: string) {
  return xml.match(new RegExp("<(?:[\\w.-]+:)?" + name + "(?:\\s[^>]*)?>([^<]*)</(?:[\\w.-]+:)?" + name + "\\s*>", "i"))?.[1]?.trim();
}
function attr(tag: string, key: string) {
  return tag.match(new RegExp("(?:^|\\s)" + key + "\\s*=\\s*([\"'])(.*?)\\1", "i"))?.[2];
}
function safeAction(action: string | undefined): action is string {
  return !!action && action.length <= 512 && /^[A-Za-z0-9_./:#-]+$/.test(action);
}
export function readSoap11Actions(xml: string): Actions | null {
  // Accept only the SOAP 1.1 binding of EFaturaEDMPort. Never follow imports or addresses from metadata.
  const soapPrefixes = Array.from(xml.matchAll(/xmlns:([\w.-]+)\s*=\s*["']http:\/\/schemas\.xmlsoap\.org\/wsdl\/soap\/["']/g), m => m[1]);
  const safePrefixes = new Set(soapPrefixes);
  for (const binding of xml.matchAll(/<((?:[\w.-]+:)?)binding\b([^>]*)>([\s\S]*?)<\/\1binding\s*>/gi)) {
    const type = attr(binding[2], "type");
    if (!type || type.split(":").pop() !== "EFaturaEDMPort") continue;
    if (!Array.from(binding[3].matchAll(/<([\w.-]+):binding\b/g)).some(m => safePrefixes.has(m[1]))) continue;
    const actions: Partial<Actions> = {};
    let invalid = false;
    for (const operation of binding[3].matchAll(/<((?:[\w.-]+:)?)operation\b([^>]*)>([\s\S]*?)<\/\1operation\s*>/gi)) {
      const name = attr(operation[2], "name");
      if (!name || !operations.includes(name as Operation)) continue;
      const soap = Array.from(operation[3].matchAll(/<([\w.-]+):operation\b([^>]*?)\/?>/g)).find(m => safePrefixes.has(m[1]));
      const action = soap && attr(soap[2], "soapAction");
      if (!safeAction(action) || actions[name as Operation]) { invalid = true; break; }
      actions[name as Operation] = action;
    }
    if (!invalid && requiredOperations.every(op => actions[op])) return actions as Actions;
  }
  return null;
}
function fallbackContract(environment=mode()): Contract {
  const configured = environment==="production"?process.env.EDM_PROD_SOAP_ACTION_PREFIX:process.env.EDM_TEST_SOAP_ACTION_PREFIX;
  const prefix = configured || "http://tempuri.org/EFaturaEDMPort/";
  return { actions: {Login: prefix+"Login", CheckCounter: prefix+"CheckCounter", Logout: prefix+"Logout", GetInvoice: prefix+"GetInvoice",GetInvoiceStatus:prefix+"GetInvoiceStatus",LoadInvoice:prefix+"LoadInvoice",CheckUser:prefix+"CheckUser",GetTurmob:prefix+"GetTurmob",SendInvoice:prefix+"SendInvoice"}, source: configured ? "configured" : "default" };
}
async function resolveContract(environment=mode()): Promise<Contract> {
  const fallback = fallbackContract(environment);
  if (fallback.source === "configured") return fallback;
  try {
    const metadata = await fetch(endpoint(environment)+"?singleWsdl", {method:"GET", redirect:"error", signal:AbortSignal.timeout(6000), headers:{Accept:"application/xml, text/xml"}});
    if (metadata.ok) {
      const length = Number(metadata.headers.get("content-length")||"0");
      if (length <= 4_000_000) {
        const xml = await metadata.text();
        const actions = xml.length <= 4_000_000 ? readSoap11Actions(xml) : null;
        if (actions) return {actions,source:"wsdl"};
      }
    }
  } catch { /* Missing metadata does not prevent the original configured test. */ }
  return fallback;
}
function header(session: string,environment=mode(),reason="Connection test") {
  return "<REQUEST_HEADER xmlns=\"\"><SESSION_ID>" + escapeXml(session) + "</SESSION_ID><CLIENT_TXN_ID>" + randomUUID() + "</CLIENT_TXN_ID><ACTION_DATE>" + new Date().toISOString() + "</ACTION_DATE><REASON>" + escapeXml(reason) + "</REASON><APPLICATION_NAME>Caliskan B2B</APPLICATION_NAME><HOSTNAME>Caliskan</HOSTNAME><CHANNEL_NAME>"+(environment==="production"?"ERP":"TEST")+"</CHANNEL_NAME><COMPRESSED>N</COMPRESSED></REQUEST_HEADER>";
}
function networkError(error: unknown, op: Operation) {
  const err = error as {name?: string; cause?: {code?: string}};
  const code = err?.cause?.code || "";
  const category: Diagnostic = err?.name==="TimeoutError" || err?.name==="AbortError" || /TIMEOUT|ETIMEDOUT/.test(code) ? "TIMEOUT" :
    /ENOTFOUND|EAI_AGAIN/.test(code) ? "DNS" : /CERT|TLS|SSL/.test(code) ? "TLS" : "NETWORK";
  return new EdmError(category,op);
}
async function boundedResponse(response:Response,limit:number,op:Operation) {
  if(!response.body)return "";
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];let total=0;
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw new EdmError("SOAP_FORMAT",op);}chunks.push(value);}
    return Buffer.concat(chunks).toString("utf8");
  }finally{reader.releaseLock();}
}
async function call(contract: Contract, op: Operation, session: string, fields = "", environment=mode()) {
  const action = contract.actions[op];
  if (!safeAction(action)) throw new EdmError("SOAP_ACTION",op);
  const xml = '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"><' + op + 'Request xmlns="http://tempuri.org/">' + header(session,environment,op==="GetTurmob"?"Taxpayer integration test":"Connection test") + fields + '</' + op + 'Request></s:Body></s:Envelope>';
  let response: Response, result: string;
  try {
    response = await fetch(endpoint(environment), { method: "POST", redirect: "error", headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '"' + action + '"' }, body: xml, signal: AbortSignal.timeout(15000) });
    result = await boundedResponse(response,24*1024*1024,op);
  } catch (error) { if(error instanceof EdmError)throw error;throw networkError(error, op); }
  // EDM documents ERROR_CODE as unused in some RequestFault versions.
  // Read only a documented numeric prefix from the short fault description,
  // never disclose raw fault messages or stack traces.
  const shortFaults=[value(result,"ERROR_SHORT_DES"),value(result,"faultstring")].filter((v):v is string=>!!v).map(v=>decodeXml(v));
  const fault=readSoapFault(result);
  const knownCode=shortFaults.map(v=>v.match(/^\s*(?:\[\s*)?(1[01]\d{3})(?:\s*\]|[\s:;.-]|$)/)?.[1]).find(Boolean)||fault?.codeFromText;
  const explicitCode=[value(result,"ERROR_CODE"),value(result,"RETURN_CODE")].find(v=>v&&/^-?\d{1,9}$/.test(v)&&v!=="0");
  const noInvoice=shortFaults.some(v=>/^fatura bulunamad[ıi][.!]?\s*$/iu.test(v.trim()));
  const providerCode=knownCode||explicitCode||(op==="GetInvoice"&&noInvoice?"11017":undefined);
  if (response.status===401 || response.status===403) throw new EdmError("HTTP_AUTH",op,response.status,providerCode);
  if (response.status===415 || (/Fault\b/i.test(result) && /ActionNotSupported|ContractFilter|SOAPAction|action.{0,80}not supported/i.test(result))) throw new EdmError("SOAP_ACTION",op,response.status,providerCode);
  if (fault) {
    const error=new EdmError("SOAP_FAULT",op,response.status,providerCode,op==="LoadInvoice"&&providerCode==="11047"?loadWarningFields(result):undefined);
    // Sanitized provider warning for the admin panel and the attempt record only; never logged.
    error.detail=(fault.warnings.join(" | ")||fault.summary).slice(0,900)||undefined;
    throw error;
  }
  if (!response.ok) throw new EdmError("HTTP_ERROR",op,response.status,providerCode);
  if (!new RegExp("<(?:[\\w.-]+:)?" + op + "Response(?:\\s|/?>)").test(result)) throw new EdmError("SOAP_FORMAT",op,response.status,undefined,op==="GetTurmob"?"TURMOB_RESPONSE_WRAPPER":undefined);
  const code = value(result, "RETURN_CODE");
  if (code !== undefined && code !== "0") throw new EdmError("EDM_REJECTED",op,response.status,providerCode);
  return result;
}
const messages: Record<Diagnostic,string> = {
  TIMEOUT:"EDM sunucusu zamanında yanıt vermedi.",
  DNS:"EDM servis adresi çözümlenemedi.",
  TLS:"EDM ile güvenli HTTPS bağlantısı kurulamadı.",
  NETWORK:"EDM sunucusuyla ağ bağlantısı kurulamadı.",
  HTTP_AUTH:"EDM web servis erişimine izin verilmedi (kullanıcı, servis yetkisi veya IP erişimi kontrol edilmeli).",
  HTTP_ERROR:"EDM web servisi başarısız HTTP yanıtı verdi.",
  SOAP_ACTION:"EDM SOAP işlem başlığını kabul etmedi. Web servis sözleşmesi kontrol edilmeli.",
  SOAP_FAULT:"EDM SOAP isteğini reddetti. Sorgu kriterleri veya web servis yetkisi kontrol edilmeli.",
  SOAP_FORMAT:"EDM beklenen SOAP yanıtını döndürmedi.",
  EDM_REJECTED:"EDM işlemi kabul etmedi.",
  NO_SESSION:"EDM geçerli oturum kimliği döndürmedi.",
  UNKNOWN:"EDM bağlantısı doğrulanamadı."
};
// Map only known validation concepts. Never return provider text, XML or customer identifiers.
// Classify only EDM's <uyarılar> part. The 11047 template itself always holds
// "UUID=<ettn> ID=<no> ... yüklenemedi ... Session ID", which is not a warning.
export function loadWarningFields(xml:string,warningTexts?:string[]){
  const fault=readSoapFault(xml);
  const legacy=["ERROR_SHORT_DES","ERROR_LONG_DES","faultstring","ERROR_DESCRIPTION"].map(k=>decodeXml((value(xml,k)||"").slice(0,5000),5000));
  const warnings=warningTexts?.length?warningTexts:fault?.rawWarnings.length?fault.rawWarnings:[...legacy,...(fault?.texts??[])];
  const detail=warnings.map(t=>t.slice(0,5000)).join(" ").replace(/\bUUID\s*=\s*\S+|\bID\s*=\s*\S+|Session\s*ID\s*[:=]?\s*\S*/gi," ");
  const tags:[RegExp,string][]=[
    [/gonderiTasiyan|taşıyıcı|tasiyici|tuzelKisi/i,"taşıyıcı"],
    [/\bvkn\b|\btckn\b|PartyIdentification|Vergi Kimlik/i,"kimlik numarası"],
    [/webAdresi|web adres/i,"satış sitesi"],[/odemeSekli|odemeTarihi|ödeme/i,"ödeme"],
    [/gonderimTarihi|gönderim tarihi/i,"gönderim tarihi"],
    [/XSLT|stylesheet/i,"fatura görsel şablonu"],[/unitCode|InvoicedQuantity/i,"miktar veya birim"],
    [/TaxTotal|TaxSubtotal|TaxCategory|KDV/i,"vergi hesapları"],[/PayableAmount|LegalMonetaryTotal|LineExtensionAmount|AllowanceCharge/i,"tutar veya iskonto"],
    [/ProfileID|InvoiceTypeCode/i,"fatura senaryosu"],[/IssueDate|IssueTime/i,"fatura tarihi"],
    [/schemeID/i,"kimlik türü"],[/Signature|VKN_TCKN|imza/i,"imza"],[/UBLVersionID|CustomizationID/i,"UBL sürümü"],[/\bUUID\b|ETTN/i,"ETTN"],[/cbc:ID\b|fatura numara|ABC2009123456789/i,"fatura numarası"],
    [/PartyName|Person|FirstName|FamilyName|unvan|ünvan/i,"taraf adı veya unvanı"],[/PostalAddress|CityName|CitySubdivisionName|adres/i,"adres"],[/currencyID|DocumentCurrencyCode|para birimi/i,"para birimi"],[/schematron|şematron|şema kontrol|XSD/i,"XML şeması"],
    [/mükerrer|daha önce yüklen|zaten kayıtlı/i,"mevcut belge"],
    [/seri numara|fatura seri/i,"fatura serisi"],[/yetki/i,"servis yetkisi"]
  ];
  return tags.filter(([pattern])=>pattern.test(detail)).map(([,label])=>label).join(", ");
}
function diagnostic(error: unknown, operation: Operation, source: Contract["source"]) {
  const e = error instanceof EdmError ? error : new EdmError("UNKNOWN",operation);
  // Never send or log provider response bodies, fault strings, credentials or session IDs.
  const parts: string[] = [e.code, e.operation, source];
  if(e.status!==undefined)parts.push("HTTP "+e.status);
  if(e.providerCode!==undefined)parts.push("EDM "+e.providerCode);
  if(e.documentReason&&e.providerCode!=="11047")parts.push(e.documentReason);
  const explanations:Record<string,string>={"11047":"EDM belgeyi yükleyemedi."+(e.documentReason?" Uyarı alanları — "+e.documentReason+".":" Ayrıntılı uyarı alınamadı."),"11062":"EDM internet satışındaki mağaza adresini okuyamadı.","11014":"EDM tarih aralığı veya belge kimliği kriterini kabul etmedi.","11015":"EDM belge yönünü kabul etmedi.","11011":"EDM kullanıcı yetkilerini alamadı.","11012":"EDM kullanıcı yetkisi bulunamadı.","11041":"EDM başlangıç tarihini alamadı.","11042":"EDM bitiş tarihini alamadı.","11017":"EDM bu ETTN ile belge bulamadı.","11019":"Yükleme yapan VKN oturum açan EDM kullanıcısına ait değil.","11020":"EDM yüklemede UBL içeriğini bulamadı.","11029":"EDM UBL şema (XSD) hatası bildirdi.","11030":"EDM UBL şematron (GİB iş kuralı) hatası bildirdi.","11040":"EDM'de tanımlı fatura serisi bulunamadı.","11045":"EDM içerik alanını boş buldu.","11046":"EDM alıcı unvanını boş buldu.","11048":"EDM bu belgenin daha önce gönderildiğini bildirdi. Tekrar göndermeyin; ETTN ile durum sorgulayın.","11056":"EDM bu belgenin daha önce yüklendiğini bildirdi. Tekrar göndermeyin; ETTN ile durum sorgulayın.","11060":"EDM internet satışı bilgisini (INTERNETSALES) kabul etmedi.","11061":"EDM internet satış detaylarını bulamadı.","11063":"EDM internet satışındaki web adresini geçersiz buldu.","11064":"EDM internet satışındaki ödeme şeklini kabul etmedi.","11065":"EDM internet satışındaki gönderim tarihini kabul etmedi.","11066":"EDM taşıyıcı bilgisini kabul etmedi.","11067":"EDM taşıyıcı bilgisini kabul etmedi.","11068":"EDM taşıyıcı bilgisini kabul etmedi.","11069":"EDM taşıyıcı bilgisini kabul etmedi.","11070":"EDM taşıyıcı bilgisini kabul etmedi."};
  return {error: (e.providerCode&&explanations[e.providerCode]||messages[e.code])+" ("+parts.join(" / ")+")",code:e.code,operation:e.operation,contractSource:source,stage:edmStageLabels[e.operation]||e.operation,...(e.providerCode?{providerCode:e.providerCode}:{})};
}
const invoiceLimit=100;
const directions=["IN","OUT","OUT-EINVOICE","OUT-EARCHIVE"] as const;
type Direction=typeof directions[number];
function decodeXml(s: string,limit=500) {
  return s.replace(/&(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});/g, entity=>{
    const named:Record<string,string>={"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'"};
    if(named[entity])return named[entity];
    const n=entity.startsWith("&#x")?parseInt(entity.slice(3,-1),16):Number(entity.slice(2,-1));
    return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):"";
  }).slice(0,limit);
}
export function invoiceSearch(input: unknown) {
  const x=input as {direction?:unknown;start?:unknown;end?:unknown;archive?:unknown};
  if(!x||!directions.includes(x.direction as Direction)||typeof x.start!=="string"||typeof x.end!=="string"||typeof x.archive!=="boolean")return null;
  const valid=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  if(!valid(x.start)||!valid(x.end)||x.start<"2000-01-01"||x.end>"2100-12-31")return null;
  const days=(Date.parse(x.end)-Date.parse(x.start))/86400000;
  if(days<0||days>30)return null;
  return {direction:x.direction as Direction,start:x.start,end:x.end,archive:x.archive};
}
export function parseInvoiceHeaders(xml: string) {
  const rows=[] as {uuid:string;number:string;issueDate:string;createdAt:string;supplier:string;customer:string;amount:string;currency:string;profile:string;status:string;type:string}[];
  const seen=new Set<string>();
  const matches=Array.from(xml.matchAll(/<((?:[\w.-]+:)?)INVOICE\b([^>]*?)>([\s\S]*?)<\/\1INVOICE\s*>/g));
  const openCount=Array.from(xml.matchAll(/<(?:[\w.-]+:)?INVOICE(?:\s|>)/g)).length;
  if(openCount!==matches.length||matches.length>invoiceLimit)throw new EdmError("SOAP_FORMAT","GetInvoice");
  for(const m of matches){
    const uuid=attr(m[2],"UUID")||"";
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uuid))throw new EdmError("SOAP_FORMAT","GetInvoice");
    const key=uuid.toLowerCase();
    if(seen.has(key))continue;
    seen.add(key);
    const h=m[3].match(/<((?:[\w.-]+:)?)HEADER(?:\s[^>]*)?>([\s\S]*?)<\/\1HEADER\s*>/)?.[2];
    if(h===undefined)throw new EdmError("SOAP_FORMAT","GetInvoice");
    const field=(name:string)=>decodeXml(value(h,name)||"");
    const amountTag=h.match(/<(?:[\w.-]+:)?PAYABLE_AMOUNT\b([^>]*)>/)?.[1]||"";
    const amount=field("PAYABLE_AMOUNT"), currency=attr(amountTag,"currencyID")||"";
    rows.push({uuid,number:decodeXml(attr(m[2],"ID")||""),issueDate:field("ISSUE_DATE"),createdAt:field("CDATE"),supplier:field("SUPPLIER"),customer:field("CUSTOMER"),amount:/^-?\d{1,18}(?:\.\d{1,8})?$/.test(amount)?amount:"",currency:/^[A-Z]{3}$/.test(currency)?currency:"",profile:field("PROFILEID"),status:field("STATUS_DESCRIPTION")||field("STATUS"),type:field("INVOICE_TYPE")});
  }
  return {rows,limitReached:matches.length===invoiceLimit};
}
const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
type DocumentFormat="PDF"|"XML";
export function documentQuery(input:unknown){
  const q=input as {uuid?:unknown;direction?:unknown;format?:unknown;number?:unknown;archive?:unknown};
  if(!q||typeof q.uuid!=="string"||!uuidPattern.test(q.uuid)||!directions.includes(q.direction as Direction)||(q.format!=="PDF"&&q.format!=="XML"))return null;
  if(q.archive!==undefined&&typeof q.archive!=="boolean")return null;
  if(q.number!==undefined&&typeof q.number!=="string")return null;
  const number=typeof q.number==="string"&&/^[A-Za-z0-9]{16}$/.test(q.number)?q.number:undefined;
  return {uuid:q.uuid,direction:q.direction as Direction,format:q.format as DocumentFormat,number,archive:q.archive===true};
}
function contentKind(bytes:Buffer){
  if(bytes.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04])))return "CONTENT_ZIP";
  if(bytes[0]===0x1f&&bytes[1]===0x8b)return "CONTENT_GZIP";
  if(bytes.subarray(0,5).toString()==="%PDF-")return "CONTENT_PDF";
  const prefix=bytes.subarray(0,256).toString("utf8").replace(/^\uFEFF/,"").trimStart();
  if(/^<!doctype html|^<html\b/i.test(prefix))return "CONTENT_HTML";
  if(prefix.startsWith("<"))return "CONTENT_XML";
  return "CONTENT_UNKNOWN";
}
// Deliberately isolated from read-only endpoints. The caller must persist a
// one-time ETTN/attempt BEFORE invoking this function. Never retry SendInvoice.
export class EdmB2BPreflightError extends Error {}
// Only sanitized provider diagnostics, never the SOAP payload or credentials.
export class EdmB2BProviderError extends Error {
 constructor(message:string,readonly code:Diagnostic,readonly providerCode?:string,readonly reason?:string,readonly operation?:Operation,readonly detail?:string){super(message);}
}
type OutgoingDirection="OUT"|"OUT-EINVOICE"|"OUT-EARCHIVE";
export async function readOutgoingInvoice(
  read:(fields:string)=>Promise<string>,uuid:string,direction:OutgoingDirection,
  archive:boolean,format:"XML"|"PDF",headerOnly=false,expand=false
){
  const directions:OutgoingDirection[]=expand&&direction!=="OUT"?[direction,"OUT"]:[direction];
  const archives=expand&&!headerOnly?[archive,!archive]:[archive];
  for(const scope of directions)for(const archived of archives){
    const fields='<INVOICE_SEARCH_KEY xmlns=""><LIMIT>1</LIMIT><UUID>'+uuid+'</UUID><READ_INCLUDED>true</READ_INCLUDED><DIRECTION>'+scope+'</DIRECTION><ISARCHIVED>'+archived+'</ISARCHIVED></INVOICE_SEARCH_KEY><HEADER_ONLY xmlns="">'+(headerOnly?"Y":"N")+'</HEADER_ONLY><INVOICE_CONTENT_TYPE xmlns="">'+format+'</INVOICE_CONTENT_TYPE>';
    let result:string;
    try{result=await read(fields);}
    catch(e){
      if(e instanceof EdmError&&e.operation==="GetInvoice"&&e.code==="SOAP_FAULT"&&e.providerCode==="11017")continue;
      throw e;
    }
    const rows=Array.from(result.matchAll(/<((?:[\w.-]+:)?)INVOICE\b([^>]*?)>([\s\S]*?)<\/\1INVOICE\s*>/g));
    const count=(result.match(/<(?:[\w.-]+:)?INVOICE\b/g)||[]).length;
    if(count!==rows.length)throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,"DOCUMENT_INVALID");
    if(!count)continue;
    if(count!==1||attr(rows[0][2],"UUID")?.toLowerCase()!==uuid.toLowerCase())
      throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,count>1?"DOCUMENT_MULTIPLE":"DOCUMENT_ID_MISMATCH");
    return {result,rows,archived,scope};
  }
  throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,headerOnly?"LOADED_DRAFT_NOT_FOUND":"DOCUMENT_EMPTY");
}
export async function sendProductionB2BInvoice(input:ReturnType<typeof import("./edm-b2b-ubl").buildB2BInvoiceUbl>,receiverAlias:string){
 if(mode()!=="production"||process.env.EDM_B2B_SEND_ENABLED!=="true")throw Error("Canlı fatura gönderimi etkin değil.");
 const {username,password}=getCredentials("production");
 if(!username||!password)throw Error("Canlı EDM bilgileri eksik.");
 let session:string|undefined,contract=fallbackContract("production"),operation:Operation="Login";
 try{
  contract=await resolveContract("production");
  if(contract.source==="default"||!safeAction(contract.actions.LoadInvoice)||!safeAction(contract.actions.GetInvoice)||!safeAction(contract.actions.SendInvoice))throw new EdmError("SOAP_ACTION","LoadInvoice");
  session=value(await call(contract,"Login","0",'<USER_NAME xmlns="">'+escapeXml(username)+'</USER_NAME><PASSWORD xmlns="">'+escapeXml(password)+'</PASSWORD>',"production"),"SESSION_ID");
  if(!session||session==="0")throw new EdmError("NO_SESSION","Login");
  operation="CheckUser";
  const result=await call(contract,"CheckUser",session,'<USER xmlns=""><IDENTIFIER>'+input.recipient.taxId+'</IDENTIFIER></USER>',"production");
  const users=Array.from(result.matchAll(/<((?:[\w.-]+:)?)USER(?:\s[^>]*)?>([\s\S]*?)<\/\1USER\s*>/g)).map(m=>({taxId:value(m[2],"IDENTIFIER")||"",alias:decodeXml(value(m[2],"ALIAS")||""),unit:value(m[2],"UNIT")||"",removed:value(m[2],"ALIAS_REMOVAL_TIME")||""}));
  if(users.length>200||users.some(u=>u.taxId!==input.recipient.taxId))throw new EdmError("SOAP_FORMAT","CheckUser");
  const pk=[...new Set(users.filter(u=>u.unit==="PK"&&u.alias&&!u.removed).map(u=>u.alias))];
  const archive=input.profile==="EARSIVFATURA";
  const to=archive?"":receiverAlias|| (pk.length===1?pk[0]:"");
  if(archive&&users.some(u=>!u.removed))throw new EdmB2BPreflightError("EDM aktif mükellef kaydı döndürdü. e-Arşiv gönderilemez; e-Fatura posta kutusu doğrulanmalı.");
  if(!archive&&!pk.length)throw new EdmB2BPreflightError("EDM aktif e-Fatura posta kutusu döndürmedi. VKN ve mükellefiyet bilgilerini kontrol edin; e-Arşiv uygunluğu ayrıca doğrulanmalı.");
  if(!archive&&!to)throw new EdmB2BPreflightError("Alıcının birden fazla aktif posta kutusu var. EDM tarafından dönen listeden alıcı posta kutusunu seçin.");
  if(!archive&&!pk.includes(to))throw new EdmB2BPreflightError("Seçilen posta kutusu artık aktif değil. Mükellef sorgusunu yenileyin.");
  // Phase 1: load a draft without assigning a fiscal serial. The caller has
  // already persisted the unique UUID; never retry a write after uncertainty.
  const headerFields='<HEADER><SENDER>'+input.issuer.party.taxId+'</SENDER><RECEIVER>'+input.recipient.taxId+'</RECEIVER><FROM>'+escapeXml(input.issuer.alias)+'</FROM><TO>'+escapeXml(to)+'</TO><INTERNETSALES>'+archive+'</INTERNETSALES><EARCHIVE>'+archive+'</EARCHIVE>'+input.internetHeader+'</HEADER>';
  operation="LoadInvoice";
  // EDM Web API v4.2.1 §4.1/§5.3 and EDM's connector sample: the UBL Invoice/ID
  // holds ABC2009123456789 ("assign a serial") and GENERATEINVOICEIDONLOAD=true
  // assigns it at load. INVOICE/@ID is not sent: a value there requests a
  // specific series (here the non-existent "ABC"). This pairing caused 11047.
  const loaded=await call(contract,operation,session,'<INVOICE TRXID="0" UUID="'+input.uuid+'" xmlns="">'+headerFields+'<CONTENT>'+Buffer.from(input.xml,"utf8").toString("base64")+'</CONTENT></INVOICE><GENERATEINVOICEIDONLOAD xmlns="">true</GENERATEINVOICEIDONLOAD>',"production");
  const loadRows=Array.from(loaded.matchAll(/<((?:[\w.-]+:)?)INVOICE\b([^>]*?)>([\s\S]*?)<\/\1INVOICE\s*>/g));
  if(value(loaded,"RETURN_CODE")!=="0"||loadRows.length!==1||attr(loadRows[0][2],"UUID")?.toLowerCase()!==input.uuid.toLowerCase())throw new EdmError("SOAP_FORMAT",operation,undefined,undefined,"LOAD_UUID_NOT_CONFIRMED");
  // Phase 2: read the exact draft back. Require identity and load status before SendInvoice.
  operation="GetInvoice";
  const direction=archive?"OUT-EARCHIVE":"OUT-EINVOICE";
  const {rows:draftRows}=await readOutgoingInvoice(fields=>call(contract,"GetInvoice",session!,fields,"production"),input.uuid,direction,false,"XML",true,true);
  const draftHeader=draftRows[0][3].match(/<((?:[\w.-]+:)?)HEADER(?:\s[^>]*)?>([\s\S]*?)<\/\1HEADER\s*>/)?.[2]||"";
  const decimalMinor=(raw:string|undefined)=>{
    if(!raw||!/^\d{1,12}(?:\.\d{1,2}0{0,6})?$/.test(raw))return null;
    const [whole,fraction=""]=raw.split(".");return Number(whole)*100+Number(fraction.padEnd(2,"0").slice(0,2));
  };
  const expectedAmount=decimalMinor(value(input.xml,"PayableAmount"));
  const actualAmount=decimalMinor(value(draftHeader,"PAYABLE_AMOUNT"));
  const currencyTag=draftHeader.match(/<(?:[\w.-]+:)?PAYABLE_AMOUNT\b([^>]*)>/)?.[1]||"";
  if(value(draftHeader,"STATUS")!=="LOAD - SUCCEED"||value(draftHeader,"SENDER")!==input.issuer.party.taxId||value(draftHeader,"RECEIVER")!==input.recipient.taxId||value(draftHeader,"PROFILEID")!==input.profile||expectedAmount===null||actualAmount!==expectedAmount||attr(currencyTag,"currencyID")!=="TRY")throw new EdmError("SOAP_FORMAT",operation,undefined,undefined,"LOADED_DRAFT_NOT_VERIFIED");
  // Phase 3: send the verified UUID with no UBL content, as required by EDM.
  operation="SendInvoice";
  const sent=await call(contract,operation,session,'<INVOICE UUID="'+input.uuid+'" TRXID="0" xmlns="">'+headerFields+'</INVOICE>',"production");
  const rows=Array.from(sent.matchAll(/<((?:[\w.-]+:)?)INVOICE\b([^>]*?)>([\s\S]*?)<\/\1INVOICE\s*>/g));
  if(value(sent,"RETURN_CODE")!=="0"||rows.length!==1||attr(rows[0][2],"UUID")?.toLowerCase()!==input.uuid.toLowerCase())throw new EdmError("SOAP_FORMAT","SendInvoice",undefined,undefined,value(sent,"RETURN_CODE")!=="0"?"SEND_RETURN_CODE_MISSING":rows.length!==1?"SEND_ROWS_"+rows.length:"SEND_UUID_NOT_CONFIRMED");
  const number=attr(rows[0][2],"ID")||"";
  if(!/^[A-Z0-9]{16}$/i.test(number)||number==="ABC2009123456789")throw new EdmError("SOAP_FORMAT","SendInvoice",undefined,undefined,"SEND_NUMBER_MISSING");
  return {uuid:input.uuid,number,status:decodeXml(value(rows[0][3],"STATUS")||"")};
 }catch(e){
  if(e instanceof EdmB2BPreflightError&&operation!=="SendInvoice")throw e;
  const message=e instanceof EdmError?diagnostic(e,operation,contract.source).error:operation==="CheckUser"?"Alıcı mükellefiyeti veya posta kutusu seçilen senaryoyla eşleşmiyor.":diagnostic(e,operation,contract.source).error;
  if(operation==="Login"||operation==="CheckUser")throw new EdmB2BPreflightError(message);
  throw new EdmB2BProviderError(message,e instanceof EdmError?e.code:"UNKNOWN",e instanceof EdmError?e.providerCode:undefined,e instanceof EdmError?e.documentReason:undefined,e instanceof EdmError?e.operation:operation,e instanceof EdmError?e.detail:undefined);
 }
 finally{if(session&&session!=="0"){try{await call(contract,"Logout",session,"","production");}catch{}}}
}
// Read an exact outgoing EDM invoice within a fresh live session. No invoice
// creation, sending, marking, or archive changes occur in this helper.
export async function fetchProductionEdmDocument(uuid:string,archive:boolean,format:DocumentFormat,direction:OutgoingDirection="OUT",expand=false){
  if(mode()!=="production"||!uuidPattern.test(uuid))throw Error("Canlı EDM ve geçerli ETTN gerekli.");
  const {username,password}=getCredentials("production");
  if(!username||!password)throw Error("Canlı EDM hesabı tanımlı değil.");
  let session:string|undefined,contract=fallbackContract("production"),operation:Operation="Login";
  try{
    contract=await resolveContract("production");
    session=value(await call(contract,"Login","0",'<USER_NAME xmlns="">'+escapeXml(username)+'</USER_NAME><PASSWORD xmlns="">'+escapeXml(password)+'</PASSWORD>',"production"),"SESSION_ID");
    if(!session||session==="0")throw new EdmError("NO_SESSION","Login");
    operation="GetInvoice";
    const {result,rows,archived,scope}=await readOutgoingInvoice(fields=>call(contract,"GetInvoice",session!,fields,"production"),uuid,direction,archive,format,false,expand);
    const h=rows[0][3].match(/<((?:[\w.-]+:)?)HEADER(?:\s[^>]*)?>([\s\S]*?)<\/\1HEADER\s*>/)?.[2]||"";
    const number=attr(rows[0][2],"ID")||"";
    const status=decodeXml(value(h,"STATUS")||"");
    const receiver=decodeXml(value(h,"RECEIVER")||"");
    const sender=decodeXml(value(h,"SENDER")||"");
    const profile=decodeXml(value(h,"PROFILEID")||"");
    const bytes=parseInvoiceDocument(result,uuid,format);
    if(!/^[A-Z0-9]{16}$/i.test(number)||!status||!receiver||!sender||!profile)throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,"HEADER_MISSING_"+[!number||! /^[A-Z0-9]{16}$/i.test(number)?"ID":"",!status?"STATUS":"",!receiver?"RECEIVER":"",!sender?"SENDER":"",!profile?"PROFILEID":""].filter(Boolean).join("_"));
    return {uuid:uuid.toLowerCase(),number,status,receiver,sender,profile,bytes,archived,scope};
  }catch(e){const safe=diagnostic(e,operation,contract.source);throw new EdmB2BProviderError(safe.error,safe.code,e instanceof EdmError?e.providerCode:undefined,e instanceof EdmError?e.documentReason:undefined,operation);}
  finally{if(session&&session!=="0"){try{await call(contract,"Logout",session,"","production");}catch{}}}
}
// GetInvoiceStatus is read-only and accepts the immutable UUID.
export async function fetchProductionEdmStatus(uuid:string){
  if(mode()!=="production"||!uuidPattern.test(uuid))throw Error("Canlı EDM ve geçerli ETTN gerekli.");
  const {username,password}=getCredentials("production");
  if(!username||!password)throw Error("Canlı EDM hesabı tanımlı değil.");
  let session:string|undefined,contract=fallbackContract("production"),operation:Operation="Login";
  try{
    contract=await resolveContract("production");
    session=value(await call(contract,"Login","0",'<USER_NAME xmlns="">'+escapeXml(username)+'</USER_NAME><PASSWORD xmlns="">'+escapeXml(password)+'</PASSWORD>',"production"),"SESSION_ID");
    if(!session||session==="0")throw new EdmError("NO_SESSION","Login");
    operation="GetInvoiceStatus";
    const result=await call(contract,operation,session,'<INVOICE TRXID="0" UUID="'+uuid+'" xmlns=""/>',"production");
    const rows=Array.from(result.matchAll(/<((?:[\w.-]+:)?)INVOICE_STATUS\b([^>]*?)>([\s\S]*?)<\/\1INVOICE_STATUS\s*>/g));
    if(rows.length!==1||attr(rows[0][2],"UUID")?.toLowerCase()!==uuid.toLowerCase())throw new EdmError("SOAP_FORMAT",operation,undefined,undefined,rows.length===0?"STATUS_EMPTY":"STATUS_ID_MISMATCH");
    const number=attr(rows[0][2],"ID")||"";
    const status=decodeXml(value(rows[0][3],"STATUS")||"");
    if(!status||status.length>100||!/^[A-Z0-9 _-]+$/i.test(status))throw new EdmError("SOAP_FORMAT",operation,undefined,undefined,"STATUS_MISSING");
    return {number:/^[A-Z0-9]{16}$/i.test(number)?number:"",status};
  }catch(e){const safe=diagnostic(e,operation,contract.source);throw new EdmB2BProviderError(safe.error,safe.code,e instanceof EdmError?e.providerCode:undefined,e instanceof EdmError?e.documentReason:undefined,operation);}
  finally{if(session&&session!=="0"){try{await call(contract,"Logout",session,"","production");}catch{}}}
}
export function parseInvoiceDocument(xml:string,uuid:string,format:DocumentFormat){
  const matches=Array.from(xml.matchAll(/<((?:[\w.-]+:)?)INVOICE\b([^>]*?)>([\s\S]*?)<\/\1INVOICE\s*>/g));
  const matching=matches.filter(m=>attr(m[2],"UUID")?.toLowerCase()===uuid.toLowerCase());
  if(matching.length!==1)throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,matches.length===0?"DOCUMENT_EMPTY":matching.length===0?"DOCUMENT_ID_MISMATCH":"DOCUMENT_DUPLICATE");
  const encoded=value(matching[0][3],"CONTENT")?.replace(/\s/g,"")||"";
  if(!encoded)throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,"CONTENT_EMPTY");
  if(encoded.length>22_400_000||encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,"CONTENT_BASE64");
  const bytes=Buffer.from(encoded,"base64");
  if(bytes.length>16*1024*1024||bytes.toString("base64")!==encoded)throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,"CONTENT_SIZE_OR_ENCODING");
  if(format==="PDF"){
    if(bytes.subarray(0,5).toString()!=="%PDF-")throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,contentKind(bytes));
  }else{
    // Do not execute XML, XSLT or provider HTML. Only return an attachment.
    const utf16le=bytes[0]===255&&bytes[1]===254;
    const utf16be=bytes[0]===254&&bytes[1]===255;
    const decoded=(utf16le?bytes.toString("utf16le"):utf16be&&bytes.length%2===0?Buffer.from(bytes).swap16().toString("utf16le"):bytes.toString("utf8")).replace(/^\uFEFF/,"").trimStart();
    if(/<!DOCTYPE|<!ENTITY/i.test(decoded)||! /^(?:<\?xml[^?]*\?>\s*)?<(?:[\w.-]+:)?Invoice(?:\s|\/?>)/.test(decoded))throw new EdmError("SOAP_FORMAT","GetInvoice",undefined,undefined,contentKind(bytes));
  }
  return bytes;
}
// Expose only structural field names, never actual taxpayer values or raw SOAP.
// Use a standard SAX parser, with bounded size/depth and no DTD or external
// entities. Keep raw provider data in request memory only.
type TurmobNode={name:string;children:TurmobNode[];text:string;attributes:Record<string,string>};
type TurmobSax={onopentag?:(tag:{name:string;attributes:Record<string,string>})=>void;onclosetag?:()=>void;ontext?:(value:string)=>void;oncdata?:(value:string)=>void;onerror?:(error:Error)=>void;ondoctype?:()=>void;write:(xml:string)=>TurmobSax;close:()=>TurmobSax};
const turmobKey=(name:string)=>name.split(":").pop()!.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/ı/g,"i").replace(/[-_]/g,"");
const turmobVkn=new Set(["vkn","vergino","verginumarasi","vergikimlikno","vergikimliknumarasi"]);
const turmobTckn=new Set(["tckn","tcno","tcnumarasi","tckimlikno","tckimliknumarasi"]);
const turmobCombined=new Set(["vkntckn","tcknvkn","vkntcknno","vergiveyatckimlikno","vergitcno","vkntc"]);
const turmobNode=(name:string):TurmobNode=>({name,children:[],text:"",attributes:{}});
function turmobFormat(reason:string):EdmError{return new EdmError("SOAP_FORMAT","GetTurmob",undefined,undefined,reason);}
function turmobTree(xml:string):TurmobNode{
  if(xml.length>1000000)throw turmobFormat("TURMOB_XML_SIZE");
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw turmobFormat("TURMOB_XML_DTD");
  const root=turmobNode("");
  const stack=[root];let count=0;
  // The existing production mock check imports transformed code from a data URL.
  const requireSax=createRequire(import.meta.url.startsWith("data:")?resolve(process.cwd(),"package.json"):import.meta.url);
  const {parser}=requireSax("sax") as {parser:(strict:boolean,options:Record<string,boolean>)=>TurmobSax};
  const p=parser(true,{xmlns:false,strictEntities:true,trim:false,normalize:false});
  p.onopentag=tag=>{
    if(++count>8000||stack.length>50)throw turmobFormat("TURMOB_XML_LIMIT");
    const child=turmobNode(tag.name);
    child.attributes=tag.attributes;
    stack[stack.length-1].children.push(child);stack.push(child);
  };
  p.onclosetag=()=>{if(stack.length<=1)throw turmobFormat("TURMOB_XML_INVALID");stack.pop();};
  p.ontext=p.oncdata=text=>{stack[stack.length-1].text+=text;};
  p.ondoctype=()=>{throw turmobFormat("TURMOB_XML_DTD");};
  p.onerror=()=>{throw turmobFormat("TURMOB_XML_INVALID");};
  try{p.write(xml).close();}catch(e){if(e instanceof EdmError)throw e;throw turmobFormat("TURMOB_XML_INVALID");}
  if(stack.length!==1||root.children.length!==1)throw turmobFormat("TURMOB_XML_INVALID");
  return root;
}
function turmobResponseNode(xml:string){
  const root=turmobTree(xml),outer=root.children[0];
  const candidates=turmobKey(outer.name)==="getturmobresponse"?[outer]:
    turmobKey(outer.name)==="envelope"?outer.children.filter(n=>turmobKey(n.name)==="body").flatMap(n=>n.children.filter(c=>turmobKey(c.name)==="getturmobresponse")):[];
  if(candidates.length!==1)throw turmobFormat("TURMOB_RESPONSE_MISSING");
  return candidates[0];
}
export function turmobResponseFields(xml:string){
  const root=turmobResponseNode(xml);
  return [...new Set(turmobDescendants(root,()=>true).map(n=>n.name.split(":").pop()!))]
    .filter(n=>/^[\p{L}_][\p{L}_.-]{0,80}$/u.test(n)&&!/^(?:SESSION_ID|REQUEST_HEADER|RESPONSE_HEADER|RETURN_CODE|CLIENT_TXN_ID)$/i.test(n)).slice(0,200);
}
function turmobJson(text:string):TurmobNode{
  let count=0;
  const convert=(name:string,value:unknown,depth:number):TurmobNode=>{
    if(++count>8000||depth>50)throw turmobFormat("TURMOB_JSON_LIMIT");
    const n=turmobNode(name);
    if(Array.isArray(value))n.children=value.map(item=>convert("item",item,depth+1));
    else if(value&&typeof value==="object")n.children=Object.entries(value).filter(([k])=>/^[\p{L}_][\p{L}_.-]{0,80}$/u.test(k)).map(([k,v])=>convert(k,v,depth+1));
    else if(typeof value==="string"||typeof value==="number"&&Number.isSafeInteger(value))n.text=String(value);
    return n;
  };
  return convert("payload",JSON.parse(text),0);
}
function turmobDescendants(node:TurmobNode,match:(n:TurmobNode)=>boolean):TurmobNode[]{
  return node.children.flatMap(n=>[...(match(n)?[n]:[]),...turmobDescendants(n,match)]);
}
const turmobLeaf=(n:TurmobNode)=>n.children.length===0;
const turmobText=(n:TurmobNode)=>turmobLeaf(n)?n.text.trim().slice(0,500):"";
function turmobField(node:TurmobNode,...names:string[]){
  const keys=new Set(names.map(turmobKey));
  const values=[...new Set(node.children.filter(n=>keys.has(turmobKey(n.name))).map(turmobText).filter(Boolean))];
  return values.length===1?values[0]:"";
}
function turmobIdentity(node:TurmobNode,keys:Set<string>){
  const values=[...new Set([...node.children.filter(n=>keys.has(turmobKey(n.name))).map(turmobText),...Object.entries(node.attributes).filter(([name])=>!name.includes(":")&&keys.has(turmobKey(name))).map(([,value])=>value.trim())].filter(Boolean))];
  // Conflicting aliases cannot be interpreted as a verified ID.
  return {value:values.length===1?values[0]:"",conflict:values.length>1,present:values.length>0};
}
export function parseTurmobPreview(xml:string,taxId:string){
  const response=turmobResponseNode(xml);
  const isIdentityField=(name:string)=>[turmobVkn,turmobTckn,turmobCombined].some(keys=>keys.has(turmobKey(name)));
  // EDM WSDL: Mukellef carries the taxpayer. Durum.sonuc is an xs:boolean.
  const taxpayers=response.children.filter(n=>turmobKey(n.name)==="mukellef");
  const statuses=taxpayers.flatMap(n=>n.children.filter(c=>turmobKey(c.name)==="durum"&&!turmobLeaf(c)));
  const official=statuses.length>0||taxpayers.some(n=>n.children.some(c=>isIdentityField(c.name)));
  const flags=statuses.flatMap(n=>n.children.filter(c=>turmobKey(c.name)==="sonuc").map(turmobText));
  const statusOK=statuses.length===1&&flags.length===1&&["true","1"].includes(flags[0]);
  const statusFailed=official&&statuses.length>0&&!statusOK;
  let results=official?taxpayers:turmobDescendants(response,n=>turmobKey(n.name)==="sonuc");
  if(!results.length)results=turmobDescendants(response,n=>turmobKey(n.name)==="getturmobresult"&&!turmobLeaf(n));
  const rows:TurmobNode[]=[];
  const resultSources:TurmobNode[]=[];
  let unreadable=false;
  const payloadKinds=new Set<string>();
  for(const result of results){
    if(official){
      payloadKinds.add("edm_mukellef");
      resultSources.push(result);
      rows.push(result);
      continue;
    }
    let source=result;
    if(turmobLeaf(result)){
      const raw=result.text.trim();
      if(!raw&&!Object.keys(result.attributes).some(isIdentityField)){payloadKinds.add("empty");continue;}
      if(raw.startsWith("<")||raw.startsWith("{")||raw.startsWith("[")){
        try{
          source=raw.startsWith("<")?turmobTree(raw):turmobJson(raw);
          payloadKinds.add(raw.startsWith("<")?"embedded_xml":"json");
        }catch{unreadable=true;payloadKinds.add("unreadable");continue;}
      }else if(raw){unreadable=true;payloadKinds.add("unrecognized_text");continue;}
      else payloadKinds.add("xml");
    }else payloadKinds.add("xml");
    resultSources.push(source);
    const hasIdentity=(n:TurmobNode)=>n.children.some(c=>isIdentityField(c.name))||Object.keys(n.attributes).some(name=>!name.includes(":")&&isIdentityField(name));
    const candidates=[...(hasIdentity(source)?[source]:[]),...turmobDescendants(source,hasIdentity)];
    if(candidates.length){
      for(const row of candidates)if(!rows.includes(row))rows.push(row);
    }else rows.push(source);
  }
  const expected=taxId.length===11?"tckn":"vkn",other=expected==="tckn"?turmobVkn:turmobTckn;
  const expectedKeys=expected==="tckn"?turmobTckn:turmobVkn;
  const identities=rows.map(row=>{
    const primary=turmobIdentity(row,expectedKeys);
    const combined=turmobIdentity(row,turmobCombined);
    // A combined field is allowed only if its exact value has the requested
    // identifier length and it does not conflict with a specific identity.
    const conflict=primary.conflict||combined.conflict||turmobDescendants(row,child=>rows.includes(child)).length>0||(!!primary.value&&!!combined.value&&primary.value!==combined.value);
    return {value:conflict?"":primary.value||combined.value,present:primary.present||combined.present,conflict};
  });
  const matches=rows.filter((_,i)=>!identities[i].conflict&&identities[i].value===taxId&&/^\d{10,11}$/.test(taxId));
  const statusField=(name:string)=>{
    // Status normally sits under MUKELLEF, not the taxpayer row.
    const outerValues=turmobDescendants(response,n=>turmobKey(n.name)===turmobKey(name)).map(turmobText).filter(Boolean);
    const innerValues=outerValues.length?[]:resultSources.flatMap(r=>turmobDescendants(r,n=>turmobKey(n.name)===turmobKey(name)).map(turmobText)).filter(Boolean);
    const values=[...new Set([...outerValues,...innerValues])];
    return values.length===1?values[0]:"";
  };
  const status={code:statusField("durumKodu"),description:statusField("durumKodAciklamasi"),state:statuses.length?(statusOK?"Başarılı":flags.length===1&&["false","0"].includes(flags[0])?"Başarısız":"Belirsiz"):statusField("durum")};
  const blocked=statusFailed||official&&taxpayers.length!==1;
  // Structural diagnostics only: no taxpayer field values or raw provider XML.
  const resultFields=[...new Set(resultSources.flatMap(r=>[r,...turmobDescendants(r,()=>true)].flatMap(n=>[n.name.split(":").pop()!,...Object.keys(n.attributes).filter(k=>!k.includes(":"))])))].filter(n=>/^[\p{L}_][\p{L}_-]{0,60}$/u.test(n)).slice(0,40);
  const diagnostics={expectedField:expected,resultCount:rows.length,presentCount:identities.filter(id=>id.present).length,validLengthCount:identities.filter(id=>/^\d+$/.test(id.value)&&id.value.length===taxId.length).length,otherFieldCount:rows.filter(r=>turmobIdentity(r,other).present).length,matchCount:matches.length,resultFields,payloadKinds:[...payloadKinds],reason:blocked?"provider_status":unreadable?"unreadable_result":matches.length===1?"matched":matches.length>1?"multiple_matches":rows.length===0?"no_result":identities.some(id=>id.conflict)?"conflicting_identity":identities.every(id=>!id.present)?"missing_identity":identities.every(id=>!/^[0-9]+$/.test(id.value)||id.value.length!==taxId.length)?"invalid_identity_format":"different_identity"};
  if(blocked||unreadable||matches.length!==1)return {identityMatched:false,status,diagnostics,record:null};
  const r=matches[0];
  const field=(n:TurmobNode,...names:string[])=>turmobField(n,...names);
  // Use only address leaves; container and item names can differ only by case.
  const addressKeys=new Set(["adresbilgileri","adresbilgisi","adres"]);
  const addresses=turmobDescendants(r,n=>(addressKeys.has(turmobKey(n.name))||turmobKey(n.name)==="item")&&n.children.some(c=>["iladi","il","ilceadi","ilce","caddesokak","mahalle","mahallesemt","acikadres"].includes(turmobKey(c.name)))).map(a=>({
    type:field(a,"adresTipiAciklamasi")||field(a,"adresTipi"),
    city:field(a,"ilAdi","il"),district:field(a,"ilceAdi","ilce"),
    address:(field(a,"acikAdres","adres")||[field(a,"mahalleSemt","mahalle"),field(a,"koy"),field(a,"caddeSokak"),field(a,"disKapiNo")&&"No: "+field(a,"disKapiNo"),field(a,"icKapiNo")&&"İç kapı: "+field(a,"icKapiNo"),field(a,"beldeBucak")].filter(Boolean).join(" ")).slice(0,500)
  })).filter(a=>a.city||a.district||a.address).slice(0,20);
  return {identityMatched:true,status,diagnostics,record:{name:field(r,"unvan","firmaUnvani","ticaretUnvani","mukellefUnvani")||field(r,"kimlikUnvani")||[field(r,"ad"),field(r,"soyad")].filter(Boolean).join(" "),taxOffice:field(r,"vergiDairesiAdi","vergiDairesi"),taxOfficeCode:field(r,"vergiDairesiKodu"),activity:field(r,"faalTerkDurumu"),addresses}};
}
export function registerEdmRoutes(app: Express, requireAdmin: RequestHandler) {
  let busy = false;
  let lastAttempt = 0;
  app.get("/api/admin/edm/status", requireAdmin, (_req, res) => {
    const { username, password } = getCredentials();
    res.set("Cache-Control", "no-store").json({ configured: Boolean(username && password), mode: mode(), sendingEnabled: false, turmobTestConfigured: Boolean(process.env.EDM_TEST_USERNAME && process.env.EDM_TEST_PASSWORD), turmobLiveEnabled:mode()==="production"&&Boolean(username&&password) });
  });
  // Independent test session: never switch the running production environment.
  let lastTurmobAttempt=0;
  const liveCooldown=new Map<string,number>();
  const liveTurmobResults=new Map<string,{expires:number;httpStatus:number;payload:Record<string,unknown>}>();
  app.post("/api/admin/edm/turmob/test",requireAdmin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(req.body?.expectedMode!=="test"||req.body?.confirmed!==true)return res.status(400).json({error:"Yalnızca test ortamı ve açık sorgu onayı kabul edilir."});
    const taxId=req.body?.taxId;
    if(typeof taxId!=="string"||!/^(?:\d{10}|\d{11})$/.test(taxId))return res.status(400).json({error:"Geçerli biçimde EDM test VKN/TCKN girin."});
    const {username,password}=getCredentials("test");
    if(!username||!password)return res.status(409).json({error:"EDM test hesabı Railway üzerinde tanımlı değil."});
    if(busy||Date.now()-lastAttempt<5000||Date.now()-lastTurmobAttempt<60000)return res.status(429).json({error:"Sorgu devam ediyor veya test sorgusu çok sık denendi."});
    busy=true;lastAttempt=lastTurmobAttempt=Date.now();
    let session:string|undefined,contract=fallbackContract("test"),operation:Operation="Login";
    try{
      contract=await resolveContract("test");
      const login=await call(contract,"Login","0",'<USER_NAME xmlns="">'+escapeXml(username)+'</USER_NAME><PASSWORD xmlns="">'+escapeXml(password)+'</PASSWORD>',"test");
      session=value(login,"SESSION_ID");
      if(!session||session==="0")throw new EdmError("NO_SESSION","Login");
      operation="GetTurmob";
      const result=await call(contract,"GetTurmob",session,'<VKN xmlns="">'+taxId+'</VKN>',"test");
      const fields=turmobResponseFields(result);
      return res.json({mode:"test",requestAccepted:true,fields,preview:parseTurmobPreview(result,taxId),checkedAt:new Date().toISOString(),verified:false});
    }catch(error){const details=diagnostic(error,operation,contract.source);console.warn("[EDM Turmob test]",details.code,details.operation,error instanceof EdmError?error.documentReason||"":"");return res.status(502).json(details);}
    finally{if(session&&session!=="0"){try{await call(contract,"Logout",session,"","test");}catch{}}busy=false;}
  });
  app.post("/api/admin/edm/turmob/lookup",requireAdmin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(mode()!=="production"||req.body?.expectedMode!=="production"||req.body?.confirmed!==true)return res.status(400).json({error:"Canlı sorgu ve 1 kontör harcama onayı gerekli."});
    const taxId=req.body?.taxId;
    if(typeof taxId!=="string"||!/^(?:\d{10}|\d{11})$/.test(taxId))return res.status(400).json({error:"Geçerli biçimde VKN/TCKN girin."});
    const {username,password}=getCredentials("production");
    if(!username||!password)return res.status(409).json({error:"Canlı EDM hesabı tanımlı değil."});
    const now=Date.now();
    for(const [id,time] of liveCooldown)if(now-time>=300000)liveCooldown.delete(id);
    for(const [id,result] of liveTurmobResults)if(now>=result.expires)liveTurmobResults.delete(id);
    const cached=liveTurmobResults.get(taxId);
    if(cached)return res.status(cached.httpStatus).json({...cached.payload,cached:true});
    if(busy||now-lastTurmobAttempt<5000||liveCooldown.has(taxId))return res.status(429).json({error:"Sorgu devam ediyor veya bu numara son 5 dakika içinde sorgulandı. Tekrar kontör harcamamak için mevcut sonucu kullanın."});
    busy=true;lastAttempt=lastTurmobAttempt=now;liveCooldown.set(taxId,now);
    let session:string|undefined,contract=fallbackContract("production"),operation:Operation="Login";
    try{
      contract=await resolveContract("production");
      const login=await call(contract,"Login","0",'<USER_NAME xmlns="">'+escapeXml(username)+'</USER_NAME><PASSWORD xmlns="">'+escapeXml(password)+'</PASSWORD>',"production");
      session=value(login,"SESSION_ID");
      if(!session||session==="0")throw new EdmError("NO_SESSION","Login");
      operation="GetTurmob";
      // No automatic retries after a paid request, including ambiguous timeouts.
      const result=await call(contract,"GetTurmob",session,'<VKN xmlns="">'+taxId+'</VKN>',"production");
      const payload={mode:"production",taxId,preview:parseTurmobPreview(result,taxId),checkedAt:new Date().toISOString(),verified:false};
      liveTurmobResults.set(taxId,{expires:Date.now()+300000,httpStatus:200,payload});
      return res.json(payload);
    }catch(error){
      const details=diagnostic(error,operation,contract.source);
      console.warn("[EDM Turmob lookup]",details.code,details.operation,error instanceof EdmError?error.documentReason||"":"");
      if(operation==="GetTurmob")liveTurmobResults.set(taxId,{expires:Date.now()+300000,httpStatus:502,payload:details});
      else liveCooldown.delete(taxId);
      return res.status(502).json(details);
    }
    finally{if(session&&session!=="0"){try{await call(contract,"Logout",session,"","production");}catch{}}busy=false;}
  });
  app.post("/api/admin/edm/check-user",requireAdmin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(req.body?.expectedMode!==mode())return res.status(409).json({error:"EDM ortamı değişti. Sayfayı yenileyin."});
    const taxId=req.body?.taxId;
    if(typeof taxId!=="string"||!/^(?:\d{10}|\d{11})$/.test(taxId))return res.status(400).json({error:"10 haneli VKN veya 11 haneli TCKN girin."});
    const {username,password}=getCredentials();
    if(!username||!password)return res.status(409).json({error:"EDM erişim bilgileri eksik."});
    if(busy||Date.now()-lastAttempt<5000)return res.status(429).json({error:"EDM sorgusu devam ediyor veya çok sık denendi."});
    busy=true;lastAttempt=Date.now();
    let session:string|undefined,contract=fallbackContract(),operation:Operation="Login";
    try{
      contract=await resolveContract();
      const login=await call(contract,"Login","0",'<USER_NAME xmlns="">'+escapeXml(username)+'</USER_NAME><PASSWORD xmlns="">'+escapeXml(password)+'</PASSWORD>');
      session=value(login,"SESSION_ID");
      if(!session||session==="0")throw new EdmError("NO_SESSION","Login");
      operation="CheckUser";
      const result=await call(contract,"CheckUser",session,'<USER xmlns=""><IDENTIFIER>'+taxId+'</IDENTIFIER></USER>');
      const users=Array.from(result.matchAll(/<((?:[\w.-]+:)?)USER(?:\s[^>]*)?>([\s\S]*?)<\/\1USER\s*>/g)).map(m=>({taxId:value(m[2],"IDENTIFIER")||"",alias:decodeXml(value(m[2],"ALIAS")||""),title:decodeXml(value(m[2],"TITLE")||""),unit:value(m[2],"UNIT")||"",removed:value(m[2],"ALIAS_REMOVAL_TIME")||""}));
      if(users.some(u=>u.taxId!==taxId)||users.length>200)throw new EdmError("SOAP_FORMAT","CheckUser");
      const mailboxes=Array.from(new Map(users.filter(u=>u.unit==="PK"&&u.alias&&!u.removed).map(({alias,title})=>[alias,{alias,title}] as const)).values());
      return res.json({mode:mode(),taxId,mailboxes,registered:users.some(u=>!u.removed),checkedAt:new Date().toISOString()});
    }catch(error){const details=diagnostic(error,operation,contract.source);console.warn("[EDM check user]",details.code,details.operation);return res.status(502).json(details);}
    finally{if(session&&session!=="0"){try{await call(contract,"Logout",session);}catch{/* No raw errors. */}}busy=false;}
  });
  app.post("/api/admin/edm/invoices",requireAdmin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if((mode()==="production"||req.body?.expectedMode!==undefined)&&req.body?.expectedMode!==mode())return res.status(409).json({error:"Canlı EDM ortamı seçildi. Sayfayı yenileyin."});
    const query=invoiceSearch(req.body);
    if(!query)return res.status(400).json({error:"Geçerli yön ve en fazla 31 günlük tarih aralığı seçin."});
    const {username,password}=getCredentials();
    if(!username||!password)return res.status(409).json({error:"Seçili EDM ortamının erişim bilgileri tanımlanmadı."});
    if(busy||Date.now()-lastAttempt<5000)return res.status(429).json({error:"EDM sorgusu devam ediyor veya çok sık denendi."});
    busy=true;lastAttempt=Date.now();
    let session:string|undefined, contract=fallbackContract();
    let operation:Operation="Login";
    try{
      contract=await resolveContract();
      const login=await call(contract,"Login","0",'<USER_NAME xmlns="">'+escapeXml(username)+'</USER_NAME><PASSWORD xmlns="">'+escapeXml(password)+'</PASSWORD>');
      session=value(login,"SESSION_ID");
      if(!session||session==="0")throw new EdmError("NO_SESSION","Login");
      operation="GetInvoice";
      // Match the provider's documented GetInvoice SOAP sequence (creation date).
      const fields='<INVOICE_SEARCH_KEY xmlns=""><LIMIT>'+invoiceLimit+'</LIMIT><READ_INCLUDED>true</READ_INCLUDED><DIRECTION>'+query.direction+'</DIRECTION><CR_START_DATE>'+query.start+'T00:00:00+03:00</CR_START_DATE><CR_END_DATE>'+query.end+'T23:59:59.999+03:00</CR_END_DATE><ISARCHIVED>'+query.archive+'</ISARCHIVED></INVOICE_SEARCH_KEY><HEADER_ONLY xmlns="">Y</HEADER_ONLY><INVOICE_CONTENT_TYPE xmlns="">XML</INVOICE_CONTENT_TYPE>';
      const response=await call(contract,"GetInvoice",session,fields);
      const data=parseInvoiceHeaders(response);
      return res.json({mode:mode(),direction:query.direction,...data,limit:invoiceLimit,checkedAt:new Date().toISOString()});
    }catch(error){
      if(operation==="GetInvoice"&&error instanceof EdmError&&error.code==="SOAP_FAULT"&&error.providerCode==="11017"){
        return res.json({mode:mode(),direction:query.direction,rows:[],limitReached:false,limit:invoiceLimit,checkedAt:new Date().toISOString()});
      }
      const details=diagnostic(error,operation,contract.source);
      console.warn("[EDM invoice list]",details.code,details.operation,details.contractSource);
      return res.status(502).json(details);
    }finally{
      if(session&&session!=="0"){try{await call(contract,"Logout",session);}catch{/* No raw errors or session logs. */}}
      busy=false;
    }
  });
  app.post("/api/admin/edm/document",requireAdmin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    res.set("X-Content-Type-Options","nosniff");
    if((mode()==="production"||req.body?.expectedMode!==undefined)&&req.body?.expectedMode!==mode())return res.status(409).json({error:"Canlı EDM ortamı seçildi. Sayfayı yenileyin."});
    const q=documentQuery(req.body);
    if(!q)return res.status(400).json({error:"Geçerli ETTN, belge yönü ve PDF/XML biçimi seçin."});
    const {username,password}=getCredentials();
    if(!username||!password)return res.status(409).json({error:"Seçili EDM ortamının erişim bilgileri tanımlanmadı."});
    if(busy||Date.now()-lastAttempt<5000)return res.status(429).json({error:"EDM sorgusu devam ediyor veya çok sık denendi."});
    busy=true;lastAttempt=Date.now();
    let session:string|undefined,contract=fallbackContract(),operation:Operation="Login";
    try{
      contract=await resolveContract();
      const login=await call(contract,"Login","0",'<USER_NAME xmlns="">'+escapeXml(username)+'</USER_NAME><PASSWORD xmlns="">'+escapeXml(password)+'</PASSWORD>');
      session=value(login,"SESSION_ID");
      if(!session||session==="0")throw new EdmError("NO_SESSION","Login");
      operation="GetInvoice";
      // Use the documented invoice-number filter when available; always verify the ETTN in the response.
      const fieldsFor=(byNumber:boolean)=>'<INVOICE_SEARCH_KEY xmlns=""><LIMIT>1</LIMIT>'+(byNumber&&q.number?'<ID>'+escapeXml(q.number)+'</ID>':'<UUID>'+escapeXml(q.uuid)+'</UUID>')+'<READ_INCLUDED>true</READ_INCLUDED><DIRECTION>'+q.direction+'</DIRECTION><ISARCHIVED>'+q.archive+'</ISARCHIVED></INVOICE_SEARCH_KEY><HEADER_ONLY xmlns="">N</HEADER_ONLY><INVOICE_CONTENT_TYPE xmlns="">'+q.format+'</INVOICE_CONTENT_TYPE>';
      let bytes:Buffer;
      try{
        bytes=parseInvoiceDocument(await call(contract,"GetInvoice",session,fieldsFor(Boolean(q.number))),q.uuid,q.format);
      }catch(error){
        const retry=q.number&&error instanceof EdmError&&((error.code==="SOAP_FAULT"&&error.providerCode==="11017")||["DOCUMENT_EMPTY","DOCUMENT_ID_MISMATCH"].includes(error.documentReason||""));
        if(!retry)throw error;
        bytes=parseInvoiceDocument(await call(contract,"GetInvoice",session,fieldsFor(false)),q.uuid,q.format);
      }
      res.set("Content-Type",q.format==="PDF"?"application/pdf":"application/xml");
      res.set("Content-Disposition",'attachment; filename="EDM-'+(mode()==="test"?"TEST-":"")+q.uuid+'.'+q.format.toLowerCase()+'"');
      res.set("Content-Security-Policy","default-src 'none'; sandbox");
      return res.send(bytes);
    }catch(error){
      if(operation==="GetInvoice"&&error instanceof EdmError&&error.code==="SOAP_FAULT"&&error.providerCode==="11017")return res.status(404).json({error:"EDM belgesi bulunamadı."});
      const details=diagnostic(error,operation,contract.source);
      console.warn("[EDM document]",details.code,details.operation,details.contractSource,error instanceof EdmError?error.documentReason||"":"");
      return res.status(502).json(details);
    }finally{
      if(session&&session!=="0"){try{await call(contract,"Logout",session);}catch{/* No raw errors. */}}
      busy=false;
    }
  });
  app.post("/api/admin/edm/test", requireAdmin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    if((mode()==="production"||req.body?.expectedMode!==undefined)&&req.body?.expectedMode!==mode())return res.status(409).json({error:"Canlı EDM ortamı seçildi. Sayfayı yenileyin."});
    const { username, password } = getCredentials();
    if (!username || !password) return res.status(409).json({ error: "Railway üzerinde seçili EDM ortamının bilgileri tanımlanmadı." });
    if (busy || Date.now() - lastAttempt < 5000) return res.status(429).json({ error: "Bir bağlantı testi zaten devam ediyor veya çok sık denendi." });
    busy = true;
    lastAttempt = Date.now();
    let session: string | undefined;
    let contract = fallbackContract();
    try {
      contract = await resolveContract();
      const login = await call(contract,"Login", "0", '<USER_NAME xmlns="">' + escapeXml(username) + '</USER_NAME><PASSWORD xmlns="">' + escapeXml(password) + '</PASSWORD>');
      session = value(login, "SESSION_ID");
      if (!session || session === "0") throw new EdmError("NO_SESSION","Login");
      let counter: number | null = null;
      let counterError: string | undefined;
      try {
        const raw = value(await call(contract,"CheckCounter", session), "COUNTER_LEFT");
        if (raw && /^-?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) counter = Number(raw);
        else throw new EdmError("SOAP_FORMAT","CheckCounter");
      } catch (error) { counterError = diagnostic(error,"CheckCounter",contract.source).error; }
      try { await call(contract,"Logout",session); } catch { /* Do not leak or log session. */ }
      session = undefined;
      return res.json({ connected: true, mode: mode(), counter, ...(counterError ? {counterError} : {}), checkedAt: new Date().toISOString() });
    } catch (error) {
      const details=diagnostic(error,"Login",contract.source);
      console.warn("[EDM test]",details.code,details.operation,details.contractSource);
      return res.status(502).json(details);
    } finally {
      if (session && session!=="0") { try { await call(contract,"Logout", session); } catch { /* Never log session or credentials. */ } }
      busy = false;
    }
  });
}
