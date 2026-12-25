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
export type EditableInvoiceDocument={invoice:{id:number;party_id:number;kind:string;issued_at:string;revision:number};lines:Array<{product_id:number;quantity:string|number;unit_price:string|number;tax_rate:string|number}>};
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
export async function add(kind:string,f:Form):Promise<any>{
 switch(kind){
  case "party":return request(path()+"/parties","POST",{name:f.name,type:f.kind||"customer",taxNumber:f.tax||"",phone:f.phone||"",email:f.email||""});
  case "product":return request(path()+"/products","POST",{name:f.name,sku:f.code,barcode:f.barcode||"",unit:f.unit||"adet",purchasePrice:Number(f.purchase),salePrice:Number(f.sale)});
  case "productEdit":return request(path()+"/products/"+Number(f.id),"PATCH",{name:f.name,sku:f.code,barcode:f.barcode||"",unit:f.unit||"adet",purchasePrice:Number(f.purchase),salePrice:Number(f.sale)});
  case "stock":return request(path()+"/stock-movements","POST",{productId:Number(f.productId),delta:Number(f.qty)*(f.direction==="decrease"?-1:1),note:f.notes||""});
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

// ---- Orders, official invoices and live document templates ----
export type ProductSale={document_no?:string|null;sale_date:string;quantity:string|number;unit_price:string|number|null;line_total:string|number|null;unit?:string|null;kind?:string;party_name?:string|null};
const amount=(v:unknown)=>v===null||v===undefined||v===""?null:Number(v);

export async function listDocuments(side:"sales"|"purchases"):Promise<RecordRow[]>{
 const entries=await request<any[]>(path()+"/data/invoices?invoiceType="+side);
 return entries.map(e=>row({...e,number:e.invoice_no,date:String(e.issued_at||"").slice(0,10),total_cents:cents(e.grand_total)}));
}
/** Price last written to this firm for this product; null when never written. */
export async function lastPartyPrice(partyId:number,productId:number,purchase:boolean):Promise<{price:number;date:string}|null>{
 const root=path()+"/parties/"+partyId+"/products/"+productId;
 if(!purchase){
  const result=await request<any>(root+"/sales-history");
  const price=amount(result.summary?.last_price);
  return price===null||!Number.isFinite(price)?null:{price,date:String(result.summary?.last_date||"")};
 }
 const result=await request<any>(root+"/movements-history");
 const found=(result.rows||[]).find((r:any)=>r.kind==="purchase"&&amount(r.unit_price)!==null);
 return found?{price:Number(found.unit_price),date:String(found.sale_date||"")}:null;
}
export async function partyProductMovements(partyId:number,productId:number,page:number):Promise<{rows:ProductSale[];totalPages:number}>{
 const result=await request<any>(path()+"/parties/"+partyId+"/products/"+productId+"/movements-history?page="+page);
 return {rows:result.rows||[],totalPages:Number(result.totalPages)||1};
}
export async function allProductMovements(productId:number,page:number):Promise<{rows:ProductSale[];totalPages:number}>{
 const result=await request<any>(path()+"/stock-products/"+productId+"/history?page="+page+"&pageSize=50");
 return {totalPages:Number(result.totalPages)||1,rows:(result.entries||[]).filter((e:any)=>e.invoice_no&&!e.voided_at).map((e:any)=>({
  document_no:e.invoice_no,sale_date:String(e.issued_at||e.created_at||"").slice(0,10),quantity:e.quantity??Math.abs(num(e.delta)),
  unit_price:e.unit_price,line_total:e.line_total,kind:e.invoice_kind||e.reason,party_name:e.party_name
 }))};
}
export async function freightCompanies():Promise<Array<{id:number;name:string}>>{
 return (await request<any[]>(path()+"/freight-companies")).map(r=>({id:Number(r.id),name:String(r.name)}));
}
export type DocumentInput={
 id?:number;revision?:number;requestKey:string;partyId:number;kind:string;date:string;
 lines:Array<{productId:number;quantity:number;unitPrice:number;taxRate:number}>;
 shipping?:{shippingType:string;packageCount:number;freightCompanyId?:number;shippingCarrierName?:string;shippingCostPayer?:string;shippingCostAmount?:string};
};
export async function saveDocument(d:DocumentInput){
 const body={partyId:d.partyId,kind:d.kind,date:d.date,lines:d.lines,...(d.shipping||{})};
 return d.id?request<any>(path()+"/invoices/"+d.id,"PATCH",{...body,expectedRevision:d.revision}):
  request<any>(path()+"/invoices","POST",{...body,requestKey:d.requestKey});
}
export type PrintKind="invoice"|"freight"|"label";
/** Data for the web panel's own templates; see document-pdf.tsx. */
export async function printData(type:PrintKind,id:string,override:{packageCount?:number;shippingType?:string}={}){
 if(type==="invoice")return request<any>(path()+"/invoices/"+(id.startsWith("archive-")?"archived/"+id.slice(8):id)+"/pdf-data");
 const label=await request<any>(path()+"/invoices/"+id+"/shipping-label");
 return {...label,shippingType:override.shippingType||label.shippingType,packageCount:override.packageCount??label.packageCount};
}

// Incoming Çalışkan B2B orders.
export type B2BOrder={id:string|number;order_number?:string;total_amount:string|number;created_at:string;status?:string;payment_status?:string;fulfillment_status?:string;billing_details?:any;customer_email?:string;items?:any[]};
export const b2bOrders=()=>request<B2BOrder[]>("/api/admin/orders?view=business-list");
export async function b2bOrderPdf(id:string|number){
 const {url}=await request<{url:string}>("/api/admin/orders/"+encodeURIComponent(String(id))+"/pdf-link","POST",{variant:"standard"});
 if(!/^https:\/\/admin\.ecalisgan\.com\/api\/admin\/orders\/pdf\/[0-9a-f]{64}$/.test(url))throw Error("PDF bağlantısı doğrulanamadı.");
 return url;
}

// Official e-documents. Nothing here sends a document to GİB.
export type OfficialMode="test"|"production";
export type OfficialInvoice={uuid:string;number:string;issueDate:string;supplier:string;customer:string;amount:string;currency:string;profile:string;status:string;type:string};
export type OfficialDraft={id:string;recipient:string;profile:string;total_minor:string;created_at:string};
export const officialStatus=()=>request<{configured:boolean;mode:OfficialMode}>("/api/admin/edm/status");
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
// The provider accepts one query every five seconds; wait once, then report.
async function afterCooldown(body:unknown,endpoint:string):Promise<Response>{
 const run=()=>fetch(API+endpoint,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+bearer},body:JSON.stringify(body)});
 let response=await run();
 if(response.status===429){await pause(5500);response=await run();}
 if(!response.ok){const failure=await response.json().catch(()=>({}));throw Error(failure.error||"Resmi fatura sorgusu tamamlanamadı ("+response.status+")");}
 return response;
}
export async function officialInvoices(direction:"IN"|"OUT",start:string,end:string,mode:OfficialMode){
 const response=await afterCooldown({direction,start,end,archive:false,expectedMode:mode},"/api/admin/edm/invoices");
 return await response.json() as {rows:OfficialInvoice[];limitReached:boolean};
}
export async function officialPdf(invoice:OfficialInvoice,direction:"IN"|"OUT",mode:OfficialMode):Promise<string>{
 const response=await afterCooldown({uuid:invoice.uuid,number:invoice.number,archive:false,direction,format:"PDF",expectedMode:mode},"/api/admin/edm/document");
 const blob=await response.blob();
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>{const text=String(reader.result||"");resolve(text.slice(text.indexOf("base64,")+7));};reader.onerror=()=>reject(Error("Belge okunamadı"));reader.readAsDataURL(blob);});
}
export async function officialDrafts(){return (await request<{rows:OfficialDraft[]}>("/api/admin/edm/drafts")).rows;}
export async function saveOfficialDraft(body:{requestId:string;mode:OfficialMode;recipient:Record<string,string>;profile:string;note:string;lines:Array<{name:string;quantity:number;unitMinor:number;vat:number}>}){
 return request<{id:string}>("/api/admin/edm/drafts","POST",body);
}
