import {XMLBuilder,XMLParser} from "fast-xml-parser";
import * as soap from "soap";

// PTT web services. Upload/delete envelopes follow PTT's own sample files
// (PttVeriYukleme.xml and PttVeriYukleme_EkDokuman); tracking uses its WSDL.
export type PttEnvironment="test"|"production";
export type PttCredentials={environment:PttEnvironment;customerId:string;password:string};
export type PttSender={name:string;address:string;city:string;district:string;phone:string;email:string;postalCode:string};
export type PttParcel={recipient:string;phone:string;email:string;address:string;city:string;district:string;weightGrams:number|null;desi:number|null;barcode:string;reference:string;codAmount:number;postalCheque:string;paymentCode:""|"MH"|"N"|"UA"};
/** rejected: PTT did not store the parcel. unknown: the request may have been stored. */
export type PttOutcome={result:"accepted"|"rejected"|"unknown";code:string;message:string};
export type PttMovement={order:number|null;action:string;center:string;date:string};
export type PttTracking={found:boolean;code:string;message:string;acceptedAt:string;acceptedCenter:string;deliveredTo:string;destination:string;movements:PttMovement[]};

const BASE="https://pttws.ptt.gov.tr";
const uploadUrl=(e:PttEnvironment)=>BASE+(e==="production"?"/PttVeriYukleme":"/PttVeriYuklemeTest")+"/services/Sorgu";
const trackingUrl=(e:PttEnvironment)=>BASE+(e==="production"?"/GonderiTakipV2":"/GonderiTakipV2Test")+"/services/Sorgu";
export const pttTrackingLink=(barcode:string)=>"https://gonderitakip.ptt.gov.tr/Track/Verify?q="+encodeURIComponent(barcode);

/** 13th digit: weights 1,3,1,3... completed to the next multiple of ten. */
export function pttBarcode(twelve:string):string{
 if(!/^\d{12}$/.test(twelve))throw Error("PTT barkodu 12 haneli olmalıdır.");
 const sum=[...twelve].reduce((t,d,i)=>t+Number(d)*(i%2?3:1),0);
 return twelve+String((10-sum%10)%10);
}
/** PTT writes ranges as "275036560000X"; the X is the check digit's place. */
export const normalizeBarcodeBase=(value:string)=>value.replace(/\s/g,"").replace(/x$/i,"");
/** Ten digits without the leading 0 or country code, or "" when it is not a Turkish number. */
export function pttPhone(value:string):string{
 const digits=value.replace(/\D/g,"").replace(/^(?:0090|90)(?=\d{10}$)/,"").replace(/^0(?=\d{10}$)/,"");
 return /^[2-5]\d{9}$/.test(digits)?digits:"";
}

const clean=(v:string)=>v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").trim();
const upper=(v:string)=>clean(v).toLocaleUpperCase("tr-TR");
const builder=new XMLBuilder({suppressEmptyNode:false});
const parser=new XMLParser({removeNSPrefix:true,parseTagValue:false,ignoreAttributes:true,trimValues:true});
const node=(fields:Record<string,unknown>)=>Object.fromEntries(Object.entries(fields).map(([k,v])=>["xsd:"+k,v]));

// The service's schema is an ordered sequence: keep the sample file's order.
export function buildUploadXml(c:PttCredentials,fileName:string,p:PttParcel,sender:PttSender|null):string{
 const phone=pttPhone(p.phone),mobile=phone.startsWith("5");
 const extras=(p.codAmount>0?"OS":"")+(p.paymentCode==="UA"?"UA":"");
 const senderPhone=sender?pttPhone(sender.phone):"";
 const parcel=node({
  aAdres:clean(p.address),...(p.weightGrams?{agirlik:p.weightGrams}:{}),aliciAdi:clean(p.recipient),
  ...(p.email?{aliciEmail:clean(p.email)}:{}),
  aliciIlAdi:upper(p.city),aliciIlceAdi:upper(p.district),
  ...(phone?(mobile?{aliciSms:phone}:{aliciTel:phone}):{}),
  barkodNo:p.barcode,...(p.desi?{desi:p.desi}:{}),
  ...(extras?{ekhizmet:extras}:{}),
  ...(sender?{gondericibilgi:node({
   gonderici_adi:clean(sender.name),gonderici_adresi:clean(sender.address),gonderici_email:clean(sender.email),
   gonderici_il_ad:upper(sender.city),gonderici_ilce_ad:upper(sender.district),gonderici_posta_kodu:clean(sender.postalCode),
   ...(senderPhone.startsWith("5")?{gonderici_sms:senderPhone}:{gonderici_telefonu:senderPhone})
  })}:{}),
  musteriReferansNo:p.reference,odeme_sart_ucreti:p.codAmount,
  ...(p.paymentCode?{odemesekli:p.paymentCode}:{}),
  ...(p.codAmount>0?{rezerve1:p.postalCheque}:{})
 });
 const body=builder.build({"kab:kabulEkle2":{"kab:input":node({
  dongu:parcel,dosyaAdi:fileName,gonderiTip:"NORMAL",gonderiTur:"KARGO",kullanici:"PttWs",musteriId:c.customerId,sifre:c.password
 })}});
 return '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:kab="http://kabul.ptt.gov.tr" xmlns:xsd="http://kabul.ptt.gov.tr/xsd"><soap:Header/><soap:Body>'+body+"</soap:Body></soap:Envelope>";
}
export function buildDeleteXml(c:PttCredentials,fileName:string,barcode:string):string{
 const body=builder.build({"kab:barkodVeriSil":{"kab:inpDelete":node({barcode,dosyaAdi:fileName,musteriId:c.customerId,sifre:c.password})}});
 return '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:kab="http://kabul.ptt.gov.tr" xmlns:xsd="http://kabul.ptt.gov.tr/xsd"><soapenv:Header/><soapenv:Body>'+body+"</soapenv:Body></soapenv:Envelope>";
}

const text=(v:unknown)=>v===null||v===undefined||typeof v==="object"?"":String(v).trim();
/** PTT documents 1 as the only success code, both for the file and for the parcel. */
export function parsePttReply(xml:string,method:"kabulEkle2"|"barkodVeriSil"):PttOutcome{
 const unknown:PttOutcome={result:"unknown",code:"",message:"PTT yanıtı okunamadı; kaydın oluşup oluşmadığı doğrulanamadı."};
 let body:any;
 try{body=parser.parse(xml)?.Envelope?.Body;}catch{return unknown;}
 if(!body)return unknown;
 if(body.Fault){
  const f=body.Fault,reason=f.Reason?.Text;
  return {result:"rejected",code:"fault",message:text(f.faultstring)||text(reason)||text(reason?.["#text"])||"PTT isteği reddetti."};
 }
 const reply=body[method+"Response"]?.return;
 const code=text(reply?.hataKodu);
 if(!code)return unknown;
 const row=Array.isArray(reply.dongu)?reply.dongu[0]:reply.dongu;
 const rowCode=text(row?.donguHataKodu);
 const ok=code==="1"&&(!rowCode||rowCode==="1");
 const message=[text(reply.aciklama),text(row?.donguAciklama)].filter((v,i,a)=>v&&a.indexOf(v)===i).join(" · ");
 return {result:ok?"accepted":"rejected",code:ok?"1":(rowCode&&rowCode!=="1"?rowCode:code),message:message||(ok?"İşlem başarılı.":"PTT işlemi reddetti.")};
}

async function post(url:string,xml:string,method:"kabulEkle2"|"barkodVeriSil",soap12:boolean):Promise<PttOutcome>{
 let response:Response;
 try{
  response=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30_000),body:xml,
   headers:soap12?{"Content-Type":'application/soap+xml; charset=utf-8; action="urn:'+method+'"'}:{"Content-Type":"text/xml; charset=utf-8",SOAPAction:'"urn:'+method+'"'}});
 }catch(error:any){
  // Only failures that happen before a connection exists prove nothing was sent.
  const code=String(error?.cause?.code||"");
  if(["ENOTFOUND","ECONNREFUSED","EAI_AGAIN","UND_ERR_CONNECT_TIMEOUT"].includes(code))return {result:"rejected",code,message:"PTT sunucusuna bağlanılamadı; gönderi iletilmedi."};
  return {result:"unknown",code:code||"timeout",message:"PTT yanıt vermedi; kaydın oluşup oluşmadığı doğrulanamadı."};
 }
 try{return parsePttReply(await response.text(),method);}
 catch{return {result:"unknown",code:"read",message:"PTT yanıtı yarım kaldı; kaydın oluşup oluşmadığı doğrulanamadı."};}
}
export const uploadParcel=(c:PttCredentials,fileName:string,p:PttParcel,sender:PttSender|null)=>post(uploadUrl(c.environment),buildUploadXml(c,fileName,p,sender),"kabulEkle2",true);
export const deleteParcel=(c:PttCredentials,fileName:string,barcode:string)=>post(uploadUrl(c.environment),buildDeleteXml(c,fileName,barcode),"barkodVeriSil",false);

/** Fill the three documented inputs using whatever spelling the WSDL declares. */
export function trackingArgs(input:any,c:PttCredentials,barcode:string):Record<string,unknown>|null{
 const out:Record<string,unknown>={},found=new Set<string>();
 for(const [key,type] of Object.entries(input||{})){
  if(key==="targetNSAlias"||key==="targetNamespace")continue;
  if(type&&typeof type==="object"){const nested=trackingArgs(type,c,barcode);if(nested)return {[key]:nested};continue;}
  const name=key.toLowerCase().replace(/[^a-z]/g,"");
  if(["barkod","barkodno","barcode","barcodeno"].includes(name)){out[key]=barcode;found.add("b");}
  else if(["kullanici","username"].includes(name)){out[key]=c.customerId;found.add("u");}
  else if(["sifre","password"].includes(name)){out[key]=c.password;found.add("p");}
 }
 return found.size===3?out:null;
}
export function parseTracking(raw:any):PttTracking{
 const r=raw?.return??raw??{};
 const list=r.dongu??r.safahatlar??[];
 const rows=(Array.isArray(list)?list:[list]).filter((x:any)=>x&&typeof x==="object");
 const movements:PttMovement[]=rows.map((x:any)=>({order:Number.isFinite(Number(x.siraNo))?Number(x.siraNo):null,action:text(x.ISLEM),center:text(x.IMERK),date:text(x.ITARIH)})).filter((m:PttMovement)=>m.action||m.center).sort((a:PttMovement,b:PttMovement)=>(a.order??0)-(b.order??0));
 return {found:movements.length>0||Boolean(text(r.ITARIH)),code:text(r.sonucKodu),message:text(r.sonucAciklama),acceptedAt:text(r.ITARIH),acceptedCenter:text(r.IMERK),deliveredTo:text(r.TESALAN),destination:text(r.VMERK),movements};
}
const fail=(message:string):never=>{throw Object.assign(Error(message),{status:502});};
const clients=new Map<PttEnvironment,Promise<soap.Client>>();
export async function trackParcel(c:PttCredentials,barcode:string,wsdl=trackingUrl(c.environment)+"?wsdl"):Promise<PttTracking>{
 let pending=clients.get(c.environment);
 if(!pending){
  pending=soap.createClientAsync(wsdl,{endpoint:wsdl.split("?")[0],disableCache:true,wsdl_options:{timeout:20_000}});
  clients.set(c.environment,pending);
  pending.catch(()=>clients.delete(c.environment));
 }
 const client=await pending.catch(()=>fail("PTT takip servisine bağlanılamadı."));
 for(const service of Object.values(client.describe()))for(const port of Object.values(service as any)){
  const method=(port as any).gonderiSorgu2?"gonderiSorgu2":"gonderiSorgu";
  const definition=(port as any)[method];if(!definition)continue;
  const args=trackingArgs(definition.input,c,barcode);
  if(!args)fail("PTT takip servisinin alanları beklenenden farklı.");
  // Never surface the library error: its config carries the request with the password.
  const reply=await (client as any)[method+"Async"](args,{timeout:30_000}).catch(()=>fail("PTT takip servisi sorguyu yanıtlamadı."));
  return parseTracking(reply[0]);
 }
 return fail("PTT takip servisinde sorgu metodu bulunamadı.");
}
/** Used by tests, whose service address differs. */
export const resetTrackingClients=()=>clients.clear();
