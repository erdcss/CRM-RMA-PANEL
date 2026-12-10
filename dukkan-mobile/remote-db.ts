import * as Crypto from "expo-crypto";
import type {Collection,Form,RecordRow} from "./local-db";

const API="https://admin.ecalisgan.com";
export type StoreInfo={id:number;name:string;role:string};
export type LoginResult={token:string;stores:StoreInfo[];user:{id:number;username:string}};
let bearer="",currentStore:StoreInfo|undefined;
const num=(v:unknown)=>Number(v||0);
const cents=(v:unknown)=>Math.round(num(v)*100);
const mill=(v:unknown)=>Math.round(num(v)*1000);
const row=(v:any)=>v as RecordRow;
const path=()=>{if(!currentStore)throw Error("Önce mağaza hesabına giriş yapın");return "/api/dukkan/stores/"+currentStore.id;};

async function request<T=any>(endpoint:string,method="GET",body?:unknown,token=bearer):Promise<T>{
 const response=await fetch(API+endpoint,{
  method,headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
  body:body===undefined?undefined:JSON.stringify(body)
 });
 const value=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(value.error||"Sunucu işlemi tamamlayamadı ("+response.status+")");
 return value as T;
}
export async function login(username:string,password:string):Promise<LoginResult>{
 const result=await request<LoginResult>("/api/dukkan/login","POST",{username:username.trim(),password},"");
 if(!result.token||!Array.isArray(result.stores)||!result.stores.length)throw Error("Mağazaya yetkili hesap bulunamadı");
 return result;
}
export async function availableStores(token:string){return request<StoreInfo[]>("/api/dukkan/stores","GET",undefined,token);}
export async function uploadedLogoUrl(){const v=await request<{dukkan_logo?:string|null}>("/api/public/branding");return v.dukkan_logo&&v.dukkan_logo.startsWith("/api/public/branding-asset/dukkan_logo?")?API+v.dukkan_logo:null;}
export function setStoreSession(token:string,store?:StoreInfo){bearer=token;currentStore=store;}
export function clearStoreSession(){bearer="";currentStore=undefined;}
export function activeStore(){return currentStore;}

const RESOURCES:Partial<Record<Collection,string>>={
 products:"products",parties:"parties",invoices:"invoices",movements:"stock-movements",ledger:"cari-movements",
 banks:"banks",bank_movements:"bank-movements",payments:"payments",instruments:"instruments",orders:"orders"
};
export async function list(kind:Collection):Promise<RecordRow[]>{
 const resource=RESOURCES[kind];
 if(!resource)throw Error("Bu modül merkezi Dükkan sisteminde henüz etkin değil: "+kind);
 const entries=await request<any[]>(path()+"/data/"+resource);
 return entries.map(e=>{
  switch(kind){
   case "products":return row({...e,code:e.sku,stock_milli:mill(e.stock),purchase_cents:cents(e.purchase_price),sale_cents:cents(e.sale_price)});
   case "parties":return row({...e,kind:e.type,balance:cents(e.balance)});
   case "invoices":return row({...e,number:e.invoice_no,date:String(e.issued_at||"").slice(0,10),total_cents:cents(e.grand_total)});
   case "movements":return row({...e,delta_milli:mill(e.delta)});
   case "ledger":return row({...e,amount_cents:cents(num(e.debit)-num(e.credit)),description:e.description});
   case "banks":return row({...e,balance:cents(e.balance)});
   case "bank_movements":return row({...e,amount_cents:cents(e.amount),description:e.note});
   case "payments":return row({...e,kind:e.direction,amount_cents:cents(e.amount)});
   case "instruments":return row({...e,kind:e.kind==="promissory"?"note":e.kind,number:e.document_no,
     due_date:e.due_date,amount_cents:cents(e.amount),status:e.status==="settled"?"collected":e.status});
   case "orders":return row({...e,number:e.order_no});
   default:return row(e);
  }
 });
}
export type CariMovement={
 id:number|string;description:string|null;document_date:string|null;created_at:string;
 debit:string|number;credit:string|number;running_balance:string|number;
 invoice_no?:string|null;invoice_kind?:string|null;document_no?:string|null;
 payment_method?:string|null;payment_direction?:string|null;archived_kind?:string|null;due_date?:string|null;
 invoice_lines?:Array<{product_name:string;quantity:string|number;unit:string;line_total:string|number;unit_price?:string|number|null;discounted_unit_price?:string|number|null;tax_rate?:string|number|null;sku?:string|null}>;
};
export type StatementLetterhead={companyName:string;companyAddress:string;companyPhone:string;companyEmail:string;showCompanyDetails:boolean};
export type CariStatement={
 letterhead?:StatementLetterhead;
 party:{id:number|string;name:string;source_cari_no?:string|null;account_code?:string|null;phone?:string|null};
 storeName?:string;entries:CariMovement[];nextOffset:number|null;offset:number;sort:string;
};
export async function getCariStatement(partyId:number,offset=0,mode:"standard"|"detailed"="detailed",sort:"latest"|"chronological"="latest"):Promise<CariStatement>{
 if(!Number.isSafeInteger(partyId)||partyId<=0)throw Error("Geçersiz cari hesap");
 if(!Number.isSafeInteger(offset)||offset<0)throw Error("Geçersiz hareket sayfası");
 return request<CariStatement>(path()+"/parties/"+partyId+
   "/statement?mode="+mode+"&sort="+sort+"&offset="+offset);
}

export async function postCariPayment(partyId:number,data:{direction:"collection"|"payment";method:"cash"|"bank"|"card";bankId?:number;amount:number;date:string;note:string;requestKey:string}){
 return request(path()+"/parties/"+partyId+"/payments","POST",data);
}
export type ReportPeriod="daily"|"weekly"|"monthly";
export type ReportDay={day:string;sales:string|number;purchases:string|number;sale_returns:string|number;purchase_returns:string|number;documents:number;archived:number};
type PeriodReport={period:ReportPeriod;offset:number;days:ReportDay[];fallback?:boolean};
const reportFields=["sales","purchases","sale_returns","purchase_returns","documents","archived"] as const;
function validateReport(value:unknown,period:ReportPeriod,offset:number):PeriodReport{
 const data=value as Partial<PeriodReport>|null;
 if(!data||!Array.isArray(data.days)||!data.days.length||data.days.length>31||data.period!==period||Number(data.offset)!==offset)throw Error("Rapor sunucusundan geçerli dönem verisi alınamadı.");
 const days=data.days.map(d=>{
  if(!d||typeof d.day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d.day)||reportFields.some(k=>d[k]===null||d[k]===undefined||d[k]===""||!Number.isFinite(Number(d[k]))))throw Error("Rapor verisi eksik veya geçersiz.");
  return {day:d.day,sales:Number(d.sales),purchases:Number(d.purchases),sale_returns:Number(d.sale_returns),purchase_returns:Number(d.purchase_returns),documents:Number(d.documents),archived:Number(d.archived)};
 });
 return {period,offset,days};
}
async function compatiblePeriodReport(period:ReportPeriod,offset:number):Promise<PeriodReport>{
 // Turkish calendar boundaries independent of the handset time zone.
 const now=new Date(Date.now()+3*60*60*1000);
 const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
 if(period==="monthly"){start.setUTCDate(1);start.setUTCMonth(start.getUTCMonth()-offset);}
 else start.setUTCDate(start.getUTCDate()-(period==="weekly"?((start.getUTCDay()+6)%7)+7*offset:offset));
 const end=new Date(start);if(period==="monthly")end.setUTCMonth(end.getUTCMonth()+1);else end.setUTCDate(end.getUTCDate()+(period==="weekly"?7:1));
 const days:ReportDay[]=[];
 for(let d=new Date(start);d<end;d.setUTCDate(d.getUTCDate()+1))days.push({day:d.toISOString().slice(0,10),sales:0,purchases:0,sale_returns:0,purchase_returns:0,documents:0,archived:0});
 const invoices=await list("invoices");
 if(!Array.isArray(invoices)||invoices.length>=5000)throw Error("Tam rapor için güncel sunucu bağlantısı gerekiyor. Eksik toplam gösterilmedi.");
 const byDay=new Map(days.map(d=>[d.day,d]));
 for(const r of invoices){
  if(r.status!=="posted"&&r.status!=="archived_import")continue;
  const d=byDay.get(String(r.date||"").slice(0,10));
  if(!d)continue;
  if(r.total_cents===null||r.total_cents===undefined||!Number.isFinite(Number(r.total_cents)))throw Error("Fatura toplamı doğrulanamadı.");
  const amount=Number(r.total_cents)/100;
  const field=({sale:"sales",purchase:"purchases",sale_return:"sale_returns",purchase_return:"purchase_returns"} as const)[String(r.kind) as "sale"|"purchase"|"sale_return"|"purchase_return"];
  if(!field)continue;
  d[field]=Math.round((Number(d[field])+amount)*100)/100;d.documents++;if(r.status==="archived_import")d.archived++;
 }
 return {...validateReport({period,offset,days},period,offset),fallback:true};
}
export async function getPeriodReport(period:ReportPeriod,offset:number):Promise<PeriodReport>{
 try{return validateReport(await request<unknown>(path()+"/report/period?period="+period+"&offset="+offset),period,offset);}
 catch{return compatiblePeriodReport(period,offset);}
}
export async function summary(){
 const r=await request<any>(path()+"/report");
 return {sales:cents(r.sales),purchases:cents(r.purchases),stockCost:cents(r.stock?.stock_cost),
  receivables:0,payables:0,cash:0,bank:cents(r.bankBalance),products:num(r.stock?.product_count),
  documents:(await list("invoices")).length,overdue:num(r.overdue?.count)};
}
export async function report(){
 const invoices=await list("invoices");
 const perMonth=new Map<string,{month:string;sales:number;purchases:number}>();
 for(const r of invoices){
  const month=String(r.date||"").slice(0,7);
  if(!/^\d{4}-\d{2}$/.test(month))continue;
  const item=perMonth.get(month)||{month,sales:0,purchases:0};
  if(r.kind==="sale")item.sales+=num(r.total_cents);
  if(r.kind==="sale_return")item.sales-=num(r.total_cents);
  if(r.kind==="purchase")item.purchases+=num(r.total_cents);
  if(r.kind==="purchase_return")item.purchases-=num(r.total_cents);
  perMonth.set(month,item);
 }
 return {monthly:Array.from(perMonth.values()).sort((a,b)=>b.month.localeCompare(a.month)).slice(0,24)};
}
export type SalesDocument={
 invoice:{id:number;invoice_no:string;kind:"sale"|"sale_return"|"purchase"|"purchase_return";party_balance?:string|number|null;party_previous_balance?:string|number|null;party_invoice_balance?:string|number|null;issued_at:string;party_name:string;party_tax_number?:string|null;party_phone?:string|null;store_name:string;subtotal:string|number;tax_total:string|number;grand_total:string|number};
 lines:Array<{id:number;quantity:string|number;unit_price:string|number;tax_rate:string|number;line_total:string|number;sku:string;product_name:string;unit:string}>;
 template?:{companyName:string;companyAddress:string;companyPhone:string;companyEmail:string;companyTaxOffice:string;companyTaxNumber:string;documentTitle:string;headerNote:string;footerNote:string;warehouseContact:string;deliveredPackages:string;productHeader:string;quantityHeader:string;unitHeader:string;priceHeader:string;taxHeader:string;amountHeader:string;color:"navy"|"blue"|"emerald"|"charcoal";layout:"classic"|"modern";paperSize:"a4"|"a5";showCompanyDetails:boolean;showPartyPhone:boolean;showPartyTaxNumber:boolean;showProductCode:boolean;showUnitPrice:boolean;showTaxRate:boolean};
 importedArchive?:boolean;
 disclaimer:string;officialInvoice:false;
};
export async function getSaleDocument(id:number):Promise<SalesDocument>{
 return request<SalesDocument>(path()+"/invoices/"+id+"/pdf-data");
}

export type EditableInvoiceDocument={invoice:{id:number;party_id:number;kind:"sale"|"purchase";issued_at:string;revision:number};lines:Array<{product_id:number;quantity:string|number;unit_price:string|number;tax_rate:string|number}>};
export async function getEditableInvoice(id:number){return request<EditableInvoiceDocument>(path()+"/invoices/"+id+"/pdf-data");}
export type AiDocumentSection="products"|"stock"|"instruments"|"parties"|"sales"|"purchases";
export type AiDocumentResult={
 section:AiDocumentSection;
 fields:Record<string,string>;
 lines:Array<{productId:string;productName:string;sku:string;quantity:string;unitPrice:string;taxRate:string}>;
 products:Array<{name:string;sku:string;barcode:string;unit:string;purchasePrice:string;salePrice:string}>;
 warnings:string[];
};
export async function extractAiDocument(section:AiDocumentSection,file:{
 name:string;mimeType:string;base64:string;
}):Promise<AiDocumentResult>{
 return request<AiDocumentResult>(path()+"/ai-documents/extract","POST",{
  section,filename:file.name,mimeType:file.mimeType,base64:file.base64
 });
}
export async function importAiProducts(products:AiDocumentResult["products"]):Promise<{created:number}>{
 return request<{created:number}>(path()+"/ai-documents/import-products","POST",{products});
}

export async function settings(){return {company:currentStore?.name||"Çalışkan Dükkan"};}
type InputLine={productId:string|number;qty:string|number;price:string|number;vat:string|number};
const lines=(v:InputLine[],isOrder=false)=>v.map(l=>({
 productId:Number(l.productId),quantity:Number(l.qty),unitPrice:Number(l.price),taxRate:isOrder?0:Number(l.vat)
}));
export async function add(kind:string,f:Form):Promise<any>{
 switch(kind){
  case "party":return request(path()+"/parties","POST",{name:f.name,type:f.kind||"customer",taxNumber:f.tax||"",phone:f.phone||"",email:f.email||""});
  case "product":return request(path()+"/products","POST",{name:f.name,sku:f.code,barcode:f.barcode||"",unit:f.unit||"adet",purchasePrice:Number(f.purchase),salePrice:Number(f.sale)});
  case "productEdit":return request(path()+"/products/"+Number(f.id),"PATCH",{name:f.name,sku:f.code,barcode:f.barcode||"",unit:f.unit||"adet",purchasePrice:Number(f.purchase),salePrice:Number(f.sale)});
  case "stock":return request(path()+"/stock-movements","POST",{productId:Number(f.productId),delta:Number(f.qty)*(f.direction==="decrease"?-1:1),note:f.notes||""});
  case "invoiceEdit":return request(path()+"/invoices/"+Number(f.id),"PATCH",{partyId:Number(f.partyId),kind:f.kind,date:f.date,expectedRevision:Number(f.revision),lines:lines(f.lines)});
  case "invoice":return request(path()+"/invoices","POST",{partyId:Number(f.partyId),kind:f.kind,date:f.date,requestKey:Crypto.randomUUID(),lines:lines(f.lines)});
  case "order":return request(path()+"/orders","POST",{partyId:Number(f.partyId),kind:f.kind,number:f.number,lines:lines(f.lines,true)});
  case "bank":return request(path()+"/banks","POST",{name:f.name,iban:f.iban||""});
  case "bankMovement":return request(path()+"/bank-movements","POST",{bankId:Number(f.bankId),type:f.direction==="out"?"withdrawal":"deposit",amount:Number(f.amount),note:f.notes||""});
  case "payment":return request(path()+"/payments","POST",{partyId:Number(f.partyId),direction:f.kind,method:f.method,bankId:f.method==="bank"?Number(f.bankId):undefined,amount:Number(f.amount),note:f.notes||""});
  case "instrument":return request(path()+"/instruments","POST",{partyId:Number(f.partyId),kind:f.kind==="note"?"promissory":f.kind,direction:f.direction,number:f.number,amount:Number(f.amount),dueDate:f.dueDate,note:f.notes||""});
  default:throw Error("Bu işlem bağlantılı Dükkan sürümünde kullanılamıyor.");
 }
}
export async function setStatus(kind:"order"|"instrument",id:number,status:string){
 if(kind!=="instrument")throw Error("Sipariş durum yönetimi henüz etkin değil.");
 return request(path()+"/instruments/"+id,"PATCH",{status:status==="collected"?"settled":status});
}

// Embed a remote published logo as a data URI: iOS expo-print cannot rely on
// local or remote image loads completing inside its print webview.
export async function b2bPrintLogoDataUri():Promise<string|null>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const branding=await fetch(API+"/api/public/branding",{signal:controller.signal});
  const data=branding.ok?await branding.json():{};
  const current=typeof data.b2b_logo==="string"&&/^\/api\/public\/branding-asset\/b2b_logo(?:\?|$)/.test(data.b2b_logo)?data.b2b_logo:"";
  for(const endpoint of [...new Set([current,"/api/public/branding-asset/b2b_logo","/api/public/branding-asset/b2b_mobile_logo"].filter(Boolean))]){
   try{
    const response=await fetch(API+endpoint,{signal:controller.signal});
    if(!response.ok||!/^image\/(png|jpeg|webp|gif)(?:;|$)/i.test(response.headers.get("content-type")||""))continue;
    const blob=await response.blob();if(!blob.size||blob.size>9000000)continue;
    const uri=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(Error("Logo okunamadı"));reader.readAsDataURL(blob);});
    if(/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(uri))return uri;
   }catch{if(controller.signal.aborted)return null;}
  }
  return null;
 }catch{return null;}finally{clearTimeout(timer);}
}
