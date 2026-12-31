import {validCarrierVkn} from "../shared/edm-carrier-vkn";
import {shippingCostNote} from "../shared/dukkan-shipping-cost";
import type {Express,RequestHandler} from "express";
import type {Pool,PoolClient} from "pg";
import {z} from "zod";
import {randomUUID} from "node:crypto";
import {calculateOrderInvoice,selectInvoiceLines,type BillingSourceLine,type ExcludedLine} from "../shared/edm-b2b-billing";
import {INVOICE_DOCUMENT_SCHEMA_SQL} from "./b2b-order-reference-schema";
import {fetchProductionEdmDocument,fetchProductionEdmStatus,sendProductionB2BInvoice,EdmB2BPreflightError,EdmB2BProviderError,edmStageLabels} from "./edm";
import {buildB2BInvoiceUbl,configuredIssuer,b2bSendEnabled,sendInputSchema,type SendInput} from "./edm-b2b-ubl";
import {validateB2BInvoiceXml} from "./edm-ubl-validate";
import {officialUuidValid,verifyB2BOfficialXml} from "./edm-official-link";
import {startOfficialLinkReconciler} from "./edm-official-reconcile";
import {installmentEvidence,retrieveIyzicoPayment} from "./iyzico";
import {resolveEdmCariRecipient} from "./dukkan-b2b-customers";

const activeMode=()=>process.env.EDM_MODE==="production"?"production":"test";
export const draftSchema=z.object({
  mode:z.enum(["test","production"]),
  requestId:z.string().uuid(),
  recipient:z.object({name:z.string().trim().min(2).max(200),taxId:z.string().regex(/^(\d{10}|\d{11})$/),taxOffice:z.string().trim().max(100),city:z.string().trim().min(1).max(100),district:z.string().trim().min(1).max(100),address:z.string().trim().min(3).max(500)}),
  profile:z.enum(["TEMELFATURA","TICARIFATURA","EARSIVFATURA"]),
  lines:z.array(z.object({name:z.string().trim().min(1).max(200),quantity:z.number().int().min(1).max(100000),unitMinor:z.number().int().min(1).max(100000000),vat:z.union([z.literal(1),z.literal(10),z.literal(20)])})).min(1).max(100),
  note:z.string().trim().max(1000)
});
// Stored order amounts are gross (including VAT); never guess a tax rate or
// silently discard discounts, shipping, installment differences or supplier splits.
const orderIdPattern=/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const excludedOrderStatus=/cancel|iptal|refund|return|failed/i;
export const paid=(row:any)=>["SUCCESS","bank_confirmed"].includes(String(row.payment_status))&&!excludedOrderStatus.test(String(row.status));
// Keep the SQL queue predicate identical to the server-side draft guard.
export const paidOrderSql="o.payment_status IN ('SUCCESS','bank_confirmed') AND COALESCE(o.status,'') !~* 'cancel|iptal|refund|return|failed'";
const minor=(v:unknown)=>{const s=String(v??"");if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s))return -1;const [whole,fraction=""]=s.split(".");return Number(whole)*100+Number(fraction.padEnd(2,"0"));};
const str=(v:unknown,max:number)=>typeof v==="string"?v.trim().slice(0,max):"";
export function carrierFromFreightCard(card:any){
 const carrierName=typeof card?.legal_name==="string"?card.legal_name.trim():"";
 const carrierTaxId=typeof card?.tax_number==="string"?card.tax_number.trim():"";
 return carrierName.length>0&&carrierName.length<=200&&validCarrierVkn(carrierTaxId)?{carrierName,carrierTaxId}:null;
}
async function freightCarrier(db:Pick<Pool,"query">,id:string){
 const tables=(await db.query("SELECT to_regclass('dukkan_invoices') AS invoices,to_regclass('dukkan_freight_companies') AS freight")).rows[0];
 if(!tables?.invoices||!tables?.freight)return null;
 const rows=(await db.query("SELECT f.legal_name,f.tax_number FROM dukkan_invoices i JOIN dukkan_freight_companies f ON f.id=i.freight_company_id AND f.store_id=i.store_id WHERE i.b2b_order_id=$1 AND i.kind='sale' AND i.status='posted' AND lower(btrim(i.shipping_type))='ambar' LIMIT 2",[id])).rows;
 return rows.length===1?carrierFromFreightCard(rows[0]):null;
}
// Orders store koli counts. Invoices list pieces when the order recorded a
// consistent koli size; otherwise the koli count is kept, never guessed.
export function invoiceQuantity(item:any):Pick<BillingSourceLine,"quantity"|"unit"|"boxes"|"unitsPerBox">{
  const boxes=Number(item?.quantity),unitsPerBox=Number(item?.unitsPerBox),total=item?.totalUnits==null?boxes*unitsPerBox:Number(item.totalUnits);
  return Number.isSafeInteger(boxes)&&boxes>0&&Number.isSafeInteger(unitsPerBox)&&unitsPerBox>0&&total===boxes*unitsPerBox?
    {quantity:total,unit:"adet",boxes,unitsPerBox}:{quantity:boxes,unit:"koli"};
}
// The order amounts and quantities a saved draft was calculated from.
function draftInvoiceSource(source:ReturnType<typeof orderDraftSource>,row:any,payload:any){
  const lines:BillingSourceLine[]=payload?.unit==="box"||!payload?.unit?
    source.lines.map((l,i)=>({name:l.name,quantity:Number(row.items[i]?.quantity),grossMinor:l.grossMinor})):source.lines;
  const excluded:ExcludedLine[]=Array.isArray(payload?.excludedLines)?payload.excludedLines:[];
  return selectInvoiceLines(lines,excluded,source.discountMinor,source.totalMinor,source.feeMinor);
}
export function orderDraftSource(row:any){
  const billing=row.billing_details&&typeof row.billing_details==="object"?row.billing_details:{};
  const items=Array.isArray(row.items)?row.items:[];
  const lines=items.map((l:any)=>({name:str(l?.name,200),...invoiceQuantity(l),grossMinor:minor(l?.total),supplier:!!l?.supplierId}));
  const totalMinor=minor(row.total_amount);
  const recipient={name:str(billing.companyName,200),taxId:str(billing.taxNumber,30),taxOffice:str(billing.taxOffice,100),city:str(billing.city,100),district:str(billing.district,100),address:str(billing.addressLine,500)};
  const reasons:string[]=[];
  if(!str(row.order_number,200))reasons.push("Sipariş numarası eksik.");
  if(!/^\d{10,11}$/.test(recipient.taxId))reasons.push("Sipariş fatura kaydında geçerli biçimde VKN/TCKN bulunmuyor.");
  if(!paid(row))reasons.push("Ödeme ve sipariş durumu kontrol edilmeli.");
  if(!lines.length||lines.length>100||lines.some((l:any)=>!l.name||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>100000||l.grossMinor<1))reasons.push("Sipariş kalemleri eksik veya desteklenmiyor.");
  if(lines.some((l:any)=>l.supplier))reasons.push("Pazaryeri tedarikçi kalemleri satıcı bazında ayrıştırılmalı.");
  const grossBeforeMinor=lines.reduce((s:number,l:any)=>s+l.grossMinor,0);
  let discountMinor=0;
  let discountRate:number|null=null;
  const evidence=row.checkout_trace?.bankTransferDiscount;
  if(evidence!==undefined&&evidence!==null){
    const rate=Number(evidence.rate),subtotal=minor(evidence.subtotal),discount=minor(evidence.discountAmount),final=minor(evidence.total);
    if(row.payment_method==="bank_transfer"&&row.payment_status==="bank_confirmed"&&rate===4&&subtotal===grossBeforeMinor&&discount===Math.round(subtotal*4/100)&&final===totalMinor&&subtotal-discount===final){
      discountMinor=discount;discountRate=rate;
    }else reasons.push("Kayıtlı havale iskontosu sipariş tutarı ile doğrulanamadı.");
  }
  // Only iyzico's own record of this payment can explain a card surcharge.
  let feeMinor=0,installmentCount:number|null=null;
  const surcharge=row.payment_method==="card"&&row.payment_status==="SUCCESS"&&discountMinor===0&&grossBeforeMinor>0&&totalMinor>grossBeforeMinor;
  const installment=row.checkout_trace?.installment;
  if(surcharge&&installment&&Number.isSafeInteger(installment.count)&&installment.count>1&&minor(installment.basketTotal)===grossBeforeMinor&&minor(installment.paidTotal)===totalMinor){
    feeMinor=totalMinor-grossBeforeMinor;installmentCount=installment.count;
  }
  const needsInstallmentCheck=surcharge&&!feeMinor;
  if(needsInstallmentCheck)reasons.push("Karttan ürün toplamından fazla tutar çekilmiş. Taksit farkı olup olmadığını iyzico'dan doğrulayın.");
  else if(totalMinor<1||grossBeforeMinor-discountMinor+feeMinor!==totalMinor)reasons.push("Açıklanamayan sipariş tutarı farkı var; kargo, ödeme veya diğer indirimler muhasebe tarafından kontrol edilmeli.");
  return {recipient,lines:lines.map(({supplier,...l}:any)=>l) as BillingSourceLine[],totalMinor,grossBeforeMinor,discountMinor,discountRate,feeMinor,installmentCount,needsInstallmentCheck,reasons};
}
export function netUnitFromGross(gross:number,qty:number,vat:number){
  if(!Number.isSafeInteger(gross)||gross<1||!Number.isSafeInteger(qty)||qty<1||![1,10,20].includes(vat))return null;
  const unit=Math.round(gross*100/(100+vat)/qty);
  const net=unit*qty;
  return unit>0&&unit<=100000000&&net+Math.round(net*vat/100)===gross?unit:null;
}
// Builds the exact UBL and SOAP internet-sale header that LoadInvoice would
// receive. Shared by sending and by the read-only XML check/download tools.
type PrepareInput={profile?:"TEMELFATURA"|"TICARIFATURA"|"EARSIVFATURA";buyerFirstName?:string;buyerLastName?:string;internet?:SendInput["internet"]};
async function prepareB2BInvoice(db:Pool|PoolClient,row:any,id:string,data:PrepareInput,issuer:NonNullable<ReturnType<typeof configuredIssuer>>,uuid:string,persist:boolean){
 const source=orderDraftSource(row),p=row.payload;
 const cari=await resolveEdmCariRecipient(db,row.user_id,source.recipient.taxId,persist);
 if(!cari.recipient||Object.keys(cari.recipient).some(k=>cari.recipient![k as keyof typeof cari.recipient]!==p.recipient?.[k]))return {ok:false as const,status:409,error:cari.reason||"Cari bilgileri taslaktan farklı. Önce taslağı cari hesaptan güncelleyin."};
 const selected=draftInvoiceSource(source,row,p);
 const totals=selected&&calculateOrderInvoice({...selected,rates:Array.isArray(p.lines)?p.lines.filter((l:any)=>!l.fee).map((l:any)=>l.vat):[],installmentCount:source.installmentCount});
 if(source.reasons.length||!totals||source.recipient.taxId!==p.recipient?.taxId||p.orderId!==id||p.orderNumber!==row.order_number||totals.totalMinor!==Number(row.total_minor)||
   JSON.stringify(totals.lines.map(l=>[l.name,l.quantity,l.unit??null,l.vat,l.originalGrossMinor,l.netMinor,l.taxMinor,l.discountNetMinor]))!==JSON.stringify((p.lines||[]).map((l:any)=>[l.name,l.quantity,l.unit??null,l.vat,l.originalGrossMinor,l.netMinor,l.taxMinor,l.discountNetMinor]))){
   return {ok:false as const,status:409,error:"Sipariş ve taslak kalemleri yeniden doğrulanamadı."};
 }
 const now=new Date(),date=now.toLocaleDateString("sv-SE",{timeZone:"Europe/Istanbul"}),time=now.toLocaleTimeString("en-GB",{timeZone:"Europe/Istanbul",hourCycle:"h23"});
 const orderDate=new Date(row.created_at).toLocaleDateString("sv-SE",{timeZone:"Europe/Istanbul"});
 const selectedProfile=data.profile??p.profile;
 const internalExists=(await db.query("SELECT to_regclass('dukkan_invoices') AS relation")).rows[0]?.relation;
 const internal=internalExists?(await db.query("SELECT to_jsonb(i) AS invoice FROM dukkan_invoices i WHERE to_jsonb(i)->>'b2b_order_id'=$1 AND i.kind='sale' AND i.status='posted' ORDER BY i.id DESC LIMIT 1",[id])).rows[0]?.invoice:null;
 const shippingType=internal?.shipping_type||(row.shipping_method==="freight"?"Ambar":row.shipping_method==="cargo"?"Kargo":null);
 const shippingNote=shippingCostNote({...internal,shipping_type:shippingType,shipping_carrier_name:internal?.shipping_carrier_name||row.shipping_details?.carrier||row.shipping_details?.companyName||data.internet?.carrierName});
 const registeredCarrier=await freightCarrier(db,id);
 if(selectedProfile==="EARSIVFATURA"&&registeredCarrier&&(data.internet?.carrierTaxId!==registeredCarrier.carrierTaxId||data.internet?.carrierName.trim()!==registeredCarrier.carrierName))return {ok:false as const,status:422,error:"Taşıyıcı bilgileri kayıtlı ambar kartıyla eşleşmiyor. Ambar kartını kontrol edip fatura ekranını yenileyin."};
 let prepared:ReturnType<typeof buildB2BInvoiceUbl>;
 try{prepared=buildB2BInvoiceUbl({uuid,date,time,orderDate,orderNumber:row.order_number,issuer,recipient:{...p.recipient,firstName:data.buyerFirstName||undefined,lastName:data.buyerLastName||undefined},profile:selectedProfile,totals,paymentMethod:row.payment_method,internet:data.internet,shippingNote});}
 catch{return {ok:false as const,status:422,error:"UBL hazırlığı tamamlanamadı. Satıcı, alıcı, tarih, ödeme ve taşıyıcı bilgilerini kontrol edin."};}
 const issues=validateB2BInvoiceXml(prepared.xml,{uuid,profile:selectedProfile,senderTaxId:issuer.party.taxId,receiverTaxId:prepared.recipient.taxId,totalMinor:Number(row.total_minor),issueDate:date},prepared.internetHeader);
 return {ok:true as const,prepared,selectedProfile,draftProfile:p.profile,issues};
}
export function registerOfficialDraftRoutes(app:Express,admin:RequestHandler,pool:Pool|undefined,retrievePayment:typeof retrieveIyzicoPayment=retrieveIyzicoPayment){
  if(!pool){
    const unavailable:RequestHandler=(_req,res)=>{res.status(503).json({error:"Fatura taslakları için PostgreSQL bağlantısı gerekli."});};
    app.get("/api/admin/edm/drafts",admin,unavailable);
    app.post("/api/admin/edm/drafts",admin,unavailable);
    app.get("/api/admin/edm/b2b-orders",admin,unavailable);
    app.get("/api/admin/edm/b2b-orders/:id",admin,unavailable);
    app.post("/api/admin/edm/b2b-orders/:id/draft",admin,unavailable);
    app.post("/api/admin/edm/b2b-orders/:id/official-link",admin,unavailable);
    app.get("/api/admin/edm/b2b-orders/:id/official-pdf",admin,unavailable);
    app.post("/api/admin/edm/b2b-orders/:id/send",admin,unavailable);
    app.post("/api/admin/edm/b2b-orders/:id/refresh-cari",admin,unavailable);
    app.post("/api/admin/edm/b2b-orders/:id/verify-installment",admin,unavailable);
    app.get("/api/admin/edm/b2b-send-status",admin,unavailable);
    app.post("/api/admin/edm/b2b-orders/:id/xml-check",admin,unavailable);
    app.post("/api/admin/edm/b2b-orders/:id/xml-download",admin,unavailable);
    app.post("/api/admin/edm/b2b-orders/:id/edm-status",admin,unavailable);
    return;
  }
  let ready:Promise<unknown>|undefined;
  const ensure=()=>ready??=(pool.query(`CREATE TABLE IF NOT EXISTS edm_official_drafts (
    id UUID PRIMARY KEY, request_id UUID UNIQUE NOT NULL, payload JSONB NOT NULL,
    net_minor BIGINT NOT NULL, tax_minor BIGINT NOT NULL, total_minor BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  ); CREATE UNIQUE INDEX IF NOT EXISTS edm_b2b_order_draft_unique ON edm_official_drafts ((payload->>'mode'),(payload->>'orderId')) WHERE payload ? 'orderId';`).then(()=>pool.query(INVOICE_DOCUMENT_SCHEMA_SQL)).then(()=>pool.query("ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual'")).catch(e=>{ready=undefined;throw e;}));
  let linksReady:Promise<unknown>|undefined;
  const ensureLinks=()=>linksReady??=(ensure().then(()=>pool.query("CREATE TABLE IF NOT EXISTS edm_b2b_official_links (order_id TEXT PRIMARY KEY, draft_id UUID UNIQUE NOT NULL, uuid UUID UNIQUE NOT NULL, invoice_number TEXT NOT NULL, archive BOOLEAN NOT NULL, pdf BYTEA NOT NULL, linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW());")).catch(e=>{linksReady=undefined;throw e;}));
  let attemptsReady:Promise<unknown>|undefined;
  // A recorded LoadInvoice fault occurred before SendInvoice. Still require
  // operator confirmation and fresh status + document checks with the same UUID.
  const reviewSql=(alias:""|"a."="")=>`(${alias}state='unknown' AND ${alias}invoice_number IS NULL AND (
    (${alias}provider_status IS NULL AND ${alias}created_at < now()-interval '24 hours')
    OR ${alias}provider_status LIKE '%(SOAP_FAULT / LoadInvoice / wsdl / HTTP 500 / EDM 11062)' 
    OR ${alias}provider_status LIKE '%(SOAP_FAULT / LoadInvoice / wsdl / HTTP 500 / EDM 11047)'))`;
  const ensureAttempts=()=>attemptsReady??=(ensureLinks().then(()=>pool.query("CREATE TABLE IF NOT EXISTS edm_b2b_send_attempts (order_id TEXT PRIMARY KEY, draft_id UUID UNIQUE NOT NULL, uuid UUID UNIQUE NOT NULL, state TEXT NOT NULL, invoice_number TEXT, provider_status TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); ALTER TABLE edm_b2b_send_attempts ADD COLUMN IF NOT EXISTS provider_detail JSONB;")).catch(e=>{attemptsReady=undefined;throw e;}));
  // Persist the immutable ETTN before any call. No automatic resend, even on timeout.
  let linking=false,sending=false;
  app.get("/api/admin/edm/b2b-send-status",admin,(_req,res)=>{
    res.set("Cache-Control","private, no-store");
    return res.json({enabled:b2bSendEnabled(),issuerConfigured:!!configuredIssuer(),mode:activeMode()});
  });
  // Match only the account that placed the order, never company name or invoice amount.
  const sourceSql="FROM b2b_orders o JOIN users u ON u.id=o.user_id AND u.role='b2b_customer'";
  // Only an admin-uploaded invoice marks the order as invoiced. Rows mirrored from
// Dükkan or from an EDM link (b2b-invoice-sync.ts) must not change EDM decisions.
const invoiceMatch="i.user_id=o.user_id AND i.order_number=o.order_number AND COALESCE(i.source,'manual')='manual'";
  const nonFailed=paidOrderSql;
  const draftJoin=" LEFT JOIN edm_official_drafts d ON d.payload->>'mode'='production' AND d.payload->>'orderId'=o.id::text";
  app.get("/api/admin/edm/b2b-orders",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(activeMode()!=="production")return res.status(409).json({error:"B2B gerçek siparişleri yalnızca canlı ortamda gösterilir."});
    const issued=req.query.tab==="issued";
    const page=Math.max(1,Math.min(10000,Number.parseInt(String(req.query.page||"1"),10)||1));
    const search=str(req.query.search,100);
    try{
      await ensureAttempts();
      const query=issued?
        "SELECT o.id::text,o.order_number,o.created_at,u.company_name AS customer,CASE WHEN i.id IS NULL THEN (d.total_minor::numeric/100)::text ELSE i.total_amount::text END AS total_amount,i.id::text AS invoice_id,COALESCE(l.invoice_number,i.invoice_number,a.invoice_number) AS invoice_number,a.uuid::text AS send_uuid,a.state AS send_state,COALESCE(l.linked_at,i.created_at,d.created_at) AS invoice_date,CASE WHEN i.id IS NULL THEN d.id::text END AS draft_id,CASE WHEN i.id IS NULL THEN jsonb_array_length(COALESCE(d.payload->'excludedLines','[]'::jsonb)) ELSE 0 END AS excluded_count,CASE WHEN l.order_id IS NOT NULL THEN 'official' WHEN i.id IS NULL AND a.order_id IS NOT NULL THEN 'submitted' WHEN i.id IS NULL THEN 'draft' ELSE 'recorded' END AS document_state, EXISTS(SELECT 1 FROM b2b_invoice_documents doc WHERE doc.invoice_id=i.id AND doc.order_id::text=o.id::text) AS has_document "+sourceSql+" LEFT JOIN b2b_invoices i ON "+invoiceMatch+draftJoin+" LEFT JOIN edm_b2b_official_links l ON l.order_id=o.id::text LEFT JOIN edm_b2b_send_attempts a ON a.order_id=o.id::text WHERE (i.id IS NOT NULL OR d.id IS NOT NULL)":
        "SELECT o.id::text,o.order_number,o.created_at,u.company_name AS customer,o.total_amount::text,o.status,o.payment_status,d.id::text AS draft_id "+sourceSql+draftJoin+" WHERE "+nonFailed+" AND d.id IS NULL AND NOT EXISTS(SELECT 1 FROM b2b_invoices i WHERE "+invoiceMatch+")";
      const r=await pool.query(query+" AND ($1='' OR strpos(lower(COALESCE(o.order_number,'')),lower($1))>0 OR strpos(lower(COALESCE(u.company_name,'')),lower($1))>0) ORDER BY "+(issued?"invoice_date DESC":"o.created_at DESC")+",o.id DESC LIMIT 51 OFFSET $2",[search,(page-1)*50]);
      return res.json({rows:r.rows.slice(0,50),hasMore:r.rows.length>50,page});
    }catch{return res.status(500).json({error:"B2B fatura listesi alınamadı."});}
  });
  app.get("/api/admin/edm/b2b-orders/:id",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(activeMode()!=="production")return res.status(409).json({error:"Canlı EDM ortamı gerekli."});
    const id=String(req.params.id);if(!orderIdPattern.test(id))return res.status(400).json({error:"Geçersiz sipariş."});
    try{
      await ensureAttempts();
      const row=(await pool.query("SELECT o.id::text,o.user_id,o.order_number,o.status,o.payment_status,o.items,o.billing_details,o.total_amount,o.payment_method,o.checkout_trace,o.shipping_method,o.shipping_details,d.id AS draft_id,d.payload AS draft_payload,d.total_minor AS draft_total_minor,a.uuid::text AS send_uuid,a.state AS send_state,a.invoice_number AS send_number,a.provider_status AS send_status,a.provider_detail AS send_detail "+sourceSql+draftJoin+" LEFT JOIN edm_b2b_send_attempts a ON a.order_id=o.id::text WHERE o.id::text=$1 AND ("+nonFailed+" OR d.id IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM b2b_invoices i WHERE "+invoiceMatch+")",[id])).rows[0];
      if(!row)return res.status(404).json({error:"Faturalanmamış B2B siparişi bulunamadı."});
      const draft=row.draft_id?{id:row.draft_id,payload:row.draft_payload}:null;
      const source=orderDraftSource(row);
      const shipping=row.shipping_details&&typeof row.shipping_details==="object"?row.shipping_details:{};
      const completed=row.checkout_trace?.completedAt;
      const verifiedCardDate=row.payment_status==="SUCCESS"&&row.checkout_trace?.result==="SUCCESS"&&typeof completed==="string"&&Number.isFinite(Date.parse(completed))?new Date(completed).toLocaleDateString("sv-SE",{timeZone:"Europe/Istanbul"}):"";
      const invoiceDate=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Istanbul"});
      const registeredCarrier=await freightCarrier(pool,id);
      const internetDefaults={invoiceDate,paymentDate:verifiedCardDate&&verifiedCardDate<=invoiceDate?verifiedCardDate:"",carrierName:row.shipping_method==="cargo"?str(shipping.carrier,200):row.shipping_method==="freight"?str(shipping.companyName,200):"",carrierTaxId:"",shippingMethod:str(row.shipping_method,30),...registeredCarrier};
      // Display the saved snapshot, not mutable current-order line values.
      if(draft){
        const p=draft.payload, saved=p.totals;
        const lines=Array.isArray(p.lines)?p.lines.map((l:any)=>({name:l.name,quantity:l.quantity,unit:l.unit??"koli",boxes:l.boxes,unitsPerBox:l.unitsPerBox,grossMinor:typeof l.originalGrossMinor==="number"?l.originalGrossMinor:l.quantity*l.unitMinor+Math.round(l.quantity*l.unitMinor*l.vat/100)})):[];
        return res.json({id,orderNumber:p.orderNumber||row.order_number,...source,internetDefaults,recipient:p.recipient,lines,totalMinor:Number(row.draft_total_minor),grossBeforeMinor:saved?.grossBeforeMinor??Number(row.draft_total_minor),discountMinor:saved?.discountGrossMinor??0,discountRate:p.discountRate??null,draft,submission:row.send_uuid?{uuid:row.send_uuid,state:row.send_state,number:row.send_number,diagnostic:row.send_state==='unknown'?row.send_status:null,technical:row.send_detail&&typeof row.send_detail==="object"?row.send_detail:null}:null});
      }
      const cari=await resolveEdmCariRecipient(pool,row.user_id,source.recipient.taxId);
      return res.json({id,orderNumber:row.order_number,...source,internetDefaults,recipient:cari.recipient??source.recipient,reasons:cari.reason?[...source.reasons,cari.reason]:source.reasons,cariSource:cari.addressSource,draft});
    }catch{return res.status(500).json({error:"Sipariş fatura bilgileri alınamadı."});}
  });
  app.post("/api/admin/edm/b2b-orders/:id/draft",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(activeMode()!=="production")return res.status(409).json({error:"Canlı EDM ortamı gerekli."});
    const id=String(req.params.id);if(!orderIdPattern.test(id))return res.status(400).json({error:"Geçersiz sipariş."});
    const input=z.object({recipient:draftSchema.shape.recipient,profile:draftSchema.shape.profile,rates:z.array(z.union([z.literal(1),z.literal(10),z.literal(20)])).min(1).max(100),excluded:z.array(z.object({index:z.number().int().min(0).max(99),name:z.string().min(1).max(200)})).max(99).default([]),confirmed:z.literal(true)}).safeParse(req.body);
    if(!input.success)return res.status(400).json({error:"Alıcı bilgilerini, KDV oranlarını ve teyidi kontrol edin."});
    try{
      await ensure();const db=await pool.connect();
      try{
        await db.query("BEGIN");
        const row=(await db.query("SELECT o.id::text,o.user_id,o.order_number,o.status,o.payment_status,o.items,o.billing_details,o.total_amount,o.payment_method,o.checkout_trace "+sourceSql+" WHERE o.id::text=$1 AND "+nonFailed+" FOR UPDATE OF o",[id])).rows[0];
        if(!row){await db.query("ROLLBACK");return res.status(404).json({error:"Sipariş bulunamadı."});}
        if((await db.query("SELECT 1 FROM b2b_orders o JOIN b2b_invoices i ON "+invoiceMatch+" WHERE o.id::text=$1 LIMIT 1",[id])).rowCount){await db.query("ROLLBACK");return res.status(409).json({error:"Siparişin faturası zaten kayıtlı."});}
        const existing=(await db.query("SELECT id FROM edm_official_drafts WHERE payload->>'mode'='production' AND payload->>'orderId'=$1",[id])).rows[0];
        if(existing){await db.query("ROLLBACK");return res.status(409).json({error:"Bu sipariş için taslak zaten var. Mevcut taslağı görüntüleyin."});}
        const source=orderDraftSource(row),v=input.data;
        const cari=await resolveEdmCariRecipient(db,row.user_id,source.recipient.taxId,true);
        if(!cari.recipient){await db.query("ROLLBACK");return res.status(409).json({error:cari.reason});}
        const selected=source.reasons.length?null:selectInvoiceLines(source.lines,v.excluded,source.discountMinor,source.totalMinor,source.feeMinor);
        if(!source.reasons.length&&!selected){await db.query("ROLLBACK");return res.status(409).json({error:"Çıkarılan kalemler siparişle eşleşmiyor. Faturada en az bir kalem kalmalıdır; ekranı yenileyip tekrar deneyin."});}
        if(source.reasons.length||!selected||v.rates.length!==selected.lines.length||!/^\d{10,11}$/.test(source.recipient.taxId)||v.recipient.taxId!==source.recipient.taxId){await db.query("ROLLBACK");return res.status(409).json({error:source.reasons.join(" ")||"Sipariş vergi numarası veya kalemleri değişmiş/eksik."});}
        if(Object.keys(cari.recipient).some(k=>cari.recipient![k as keyof typeof cari.recipient]!==v.recipient[k as keyof typeof v.recipient])){await db.query("ROLLBACK");return res.status(409).json({error:"Fatura bilgileri cari hesaptaki güncel kayıtla aynı olmalıdır. Cari hesabı düzenleyip ekranı yenileyin."});}
        const totals=calculateOrderInvoice({...selected,rates:v.rates,installmentCount:source.installmentCount});
        if(!totals){await db.query("ROLLBACK");return res.status(422).json({error:"KDV veya sipariş toplamı kuruş düzeyinde doğrulanamadı. Muhasebe kontrolü gerekli."});}
        const payload={mode:"production",orderId:id,orderNumber:row.order_number,recipient:cari.recipient,profile:v.profile,calculationVersion:2,lines:totals.lines,totals,discountRate:source.discountRate,feeMinor:selected.feeMinor,installmentCount:source.installmentCount,note:"B2B sipariş: "+row.order_number,unit:"piece",orderTotalMinor:source.totalMinor,
          excludedLines:v.excluded.map(e=>{const l=source.lines[e.index];return {index:e.index,name:l.name,quantity:l.quantity,unit:l.unit,grossMinor:l.grossMinor};})};
        const net=totals.netMinor,tax=totals.taxMinor;
        const draftId=randomUUID();await db.query("INSERT INTO edm_official_drafts(id,request_id,payload,net_minor,tax_minor,total_minor) VALUES($1,$2,$3,$4,$5,$6)",[draftId,randomUUID(),JSON.stringify(payload),net,tax,net+tax]);
        await db.query("COMMIT");return res.status(201).json({id:draftId,sent:false});
      }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e;}finally{db.release();}
    }catch{return res.status(500).json({error:"Sipariş fatura taslağı oluşturulamadı."});}
  });
  // Asks iyzico how an existing card payment was made and stores the answer only
  // when it matches this order exactly. It never charges, refunds or invoices.
  app.post("/api/admin/edm/b2b-orders/:id/verify-installment",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    const id=String(req.params.id);
    if(activeMode()!=="production"||!orderIdPattern.test(id))return res.status(400).json({error:"Canlı ortam ve geçerli sipariş gerekli."});
    try{
      await ensure();
      const row=(await pool.query("SELECT o.id::text,o.order_number,o.status,o.payment_status,o.payment_id,o.items,o.billing_details,o.total_amount,o.payment_method,o.checkout_trace,d.id AS draft_id "+sourceSql+draftJoin+" WHERE o.id::text=$1 AND "+nonFailed,[id])).rows[0];
      if(!row||row.draft_id||!row.payment_id)return res.status(409).json({error:"Taslağı olmayan, iyzico ödeme numarası kayıtlı bir kart siparişi gerekli."});
      const source=orderDraftSource(row);
      if(!source.needsInstallmentCheck)return res.status(409).json({error:"Bu siparişte doğrulanacak kart farkı yok. Ekranı yenileyin."});
      let payment;
      try{payment=await retrievePayment(String(row.payment_id));}
      catch(error){return res.status(502).json({error:"iyzico'dan ödeme bilgisi alınamadı: "+(error instanceof Error?error.message:"bağlantı hatası")});}
      const evidence=installmentEvidence(payment);
      if(!evidence||String(payment.paymentStatus||"").toUpperCase()!=="SUCCESS"||evidence.paymentId!==String(row.payment_id)||payment.basketId!==row.order_number||(payment.currency&&payment.currency!=="TRY")||minor(evidence.basketTotal)!==source.grossBeforeMinor||minor(evidence.paidTotal)!==source.totalMinor)
        return res.status(409).json({error:"iyzico kaydı siparişin tutarlarıyla eşleşmedi. Bilgi kaydedilmedi; ödemeyi iyzico panelinden kontrol edin."});
      if(evidence.count<2)return res.status(409).json({error:"iyzico bu ödemeyi tek çekim olarak bildiriyor. Fark taksitten kaynaklanmıyor; muhasebe kontrolü gerekli."});
      await pool.query("UPDATE b2b_orders SET checkout_trace=COALESCE(checkout_trace,'{}'::jsonb)||$2::jsonb WHERE id::text=$1",[id,JSON.stringify({installment:evidence})]);
      return res.json({count:evidence.count,feeMinor:source.totalMinor-source.grossBeforeMinor});
    }catch{return res.status(500).json({error:"Taksit bilgisi doğrulanamadı."});}
  });
  app.post("/api/admin/edm/b2b-orders/:id/refresh-cari",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    const id=String(req.params.id);
    if(activeMode()!=="production"||!orderIdPattern.test(id)||req.body?.confirmed!==true)return res.status(400).json({error:"Canlı ortam, geçerli sipariş ve onay gerekli."});
    try{
      await ensureAttempts();const db=await pool.connect();
      try{
        await db.query("BEGIN");
        const row=(await db.query("SELECT o.id::text,o.user_id,o.billing_details,d.id AS draft_id,d.payload "+sourceSql+draftJoin+" WHERE o.id::text=$1 AND d.id IS NOT NULL AND "+nonFailed+" AND NOT EXISTS(SELECT 1 FROM b2b_invoices i WHERE "+invoiceMatch+") FOR UPDATE OF o",[id])).rows[0];
        if(!row||(await db.query("SELECT 1 FROM edm_b2b_official_links WHERE order_id=$1 UNION ALL SELECT 1 FROM edm_b2b_send_attempts WHERE order_id=$1",[id])).rowCount){await db.query("ROLLBACK");return res.status(409).json({error:"Yalnız henüz gönderim yapılmamış taslak güncellenebilir."});}
        const cari=await resolveEdmCariRecipient(db,row.user_id,row.billing_details?.taxNumber,true);
        if(!cari.recipient||cari.recipient.taxId!==row.payload?.recipient?.taxId){await db.query("ROLLBACK");return res.status(409).json({error:cari.reason||"Taslağın vergi numarası cariyle eşleşmiyor."});}
        await db.query("UPDATE edm_official_drafts SET payload=jsonb_set(payload,'{recipient}',$2::jsonb) WHERE id=$1",[row.draft_id,JSON.stringify(cari.recipient)]);
        await db.query("COMMIT");return res.json({updated:true,recipient:cari.recipient,addressSource:cari.addressSource});
      }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e;}finally{db.release();}
    }catch{return res.status(500).json({error:"Cari bilgileri taslağa aktarılamadı."});}
  });
  app.post("/api/admin/edm/b2b-orders/:id/send",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(!b2bSendEnabled())return res.status(409).json({error:"Canlı fatura gönderimi etkin değil. Satıcı tanımı ve EDM gönderim testi doğrulanmalı."});
    const id=String(req.params.id),input=sendInputSchema.extend({recovery:z.object({uuid:z.string().uuid(),portalChecked:z.literal(true),orderNumber:z.string().min(1)}).optional(),profile:z.enum(["TEMELFATURA","TICARIFATURA","EARSIVFATURA"]).optional()}).safeParse(req.body),issuer=configuredIssuer();
    if(!input.success&&input.error.issues.some(issue=>issue.path.join(".")==="internet.carrierTaxId"))return res.status(422).json({error:"Taşıyıcı VKN geçersiz. Taşıma belgesindeki gerçek 10 haneli VKN’yi girin."});
    if(!orderIdPattern.test(id)||!input.success||!issuer)return res.status(400).json({error:"Belge ve gönderim bilgilerini kontrol edin."});
    if(sending||linking)return res.status(429).json({error:"Başka bir belge işlemi devam ediyor."});
    const recovery=input.data.recovery;
    let previousStatus:string|null=null;
    sending=true;
    let prepared:ReturnType<typeof buildB2BInvoiceUbl>|undefined;
    let attemptId:string|undefined;
    try{
      await ensureAttempts();
      if(recovery){
        const original=(await pool.query(`SELECT a.uuid,a.provider_status,d.payload->>'profile' AS profile FROM edm_b2b_send_attempts a
          JOIN edm_official_drafts d ON d.id=a.draft_id
          WHERE a.order_id=$1 AND a.uuid=$2 AND ${reviewSql("a.")}`,[id,recovery.uuid])).rows[0];
        if(!original||original.profile!==input.data.profile)return res.status(409).json({error:"Bu kayıt için kurtarma koşulları sağlanmadı."});
        previousStatus=original.provider_status;
        if(!await missingAtEdm(recovery.uuid,original.profile))return res.status(409).json({error:"EDM kontrolü kesinleşmedi veya bir belge bulundu. Gönderim engellendi."});
      }
      const db=await pool.connect();
      try{
        await db.query("BEGIN");
        const row=(await db.query("SELECT o.id::text,o.user_id,o.order_number,o.created_at,o.status,o.payment_status,o.items,o.billing_details,o.total_amount,o.payment_method,o.checkout_trace,o.shipping_method,o.shipping_details,d.id AS draft_id,d.payload,d.total_minor "+sourceSql+draftJoin+" WHERE o.id::text=$1 AND d.id IS NOT NULL AND "+nonFailed+" AND NOT EXISTS(SELECT 1 FROM b2b_invoices i WHERE "+invoiceMatch+") FOR UPDATE OF o",[id])).rows[0];
        if(!row||row.payload?.calculationVersion!==2){await db.query("ROLLBACK");return res.status(409).json({error:"Güncel hesaplama sürümünde kaydedilmiş ödenmiş sipariş taslağı gerekli."});}
        if((recovery&&recovery.orderNumber!==row.order_number)||(await db.query("SELECT 1 FROM edm_b2b_official_links WHERE order_id=$1 UNION ALL SELECT 1 FROM edm_b2b_send_attempts WHERE order_id=$1 AND uuid IS DISTINCT FROM $2::uuid",[id,recovery?.uuid??null])).rowCount){await db.query("ROLLBACK");return res.status(409).json({error:"Bu sipariş için gönderim denemesi veya resmi belge mevcut. Tekrar göndermeyin; ETTN ile durum sorgulayın."});}
        const uuid=recovery?.uuid??randomUUID();
        const built=await prepareB2BInvoice(db,row,id,input.data,issuer,uuid,true);
        if(!built.ok){await db.query("ROLLBACK");return res.status(built.status).json({error:built.error});}
        const blocking=built.issues.filter(i=>i.level==="error");
        if(blocking.length){await db.query("ROLLBACK");return res.status(422).json({error:"XML doğrulaması başarısız; EDM'ye gönderim yapılmadı. "+blocking.slice(0,5).map(i=>i.message).join(" "),issues:built.issues});}
        prepared=built.prepared;
        const selectedProfile=built.selectedProfile,p={profile:built.draftProfile};
        const inserted=recovery?await db.query(`UPDATE edm_b2b_send_attempts SET state='attempting',provider_status='MANUAL_RECOVERY'
          WHERE order_id=$1 AND draft_id=$2 AND uuid=$3 AND ${reviewSql()} RETURNING uuid`,[id,row.draft_id,uuid]):await db.query("INSERT INTO edm_b2b_send_attempts(order_id,draft_id,uuid,state) VALUES($1,$2,$3,'attempting') ON CONFLICT DO NOTHING RETURNING uuid",[id,row.draft_id,uuid]);
        if(!inserted.rowCount){await db.query("ROLLBACK");return res.status(409).json({error:"Gönderim zaten başlatılmış."});}
        if(selectedProfile!==p.profile)await db.query("UPDATE edm_official_drafts SET payload=jsonb_set(payload,'{profile}',$2::jsonb) WHERE id=$1",[row.draft_id,JSON.stringify(selectedProfile)]);
        await db.query("COMMIT");attemptId=uuid;
      }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e;}finally{db.release();}
      if(!prepared||!attemptId)throw Error("Fatura hazırlığı tamamlanamadı.");
      const result=await sendProductionB2BInvoice(prepared,input.data.receiverAlias||"");
      await pool.query("UPDATE edm_b2b_send_attempts SET state='accepted',invoice_number=$2,provider_status=$3 WHERE uuid=$1",[attemptId,result.number,result.status]);
      return res.status(202).json({submitted:true,uuid:result.uuid,number:result.number,status:result.status,final:false});
    }catch(error){
      if(recovery&&attemptId&&error instanceof EdmB2BPreflightError){
        await pool.query("UPDATE edm_b2b_send_attempts SET state='unknown',provider_status=$2 WHERE uuid=$1 AND state='attempting' AND provider_status='MANUAL_RECOVERY'",[attemptId,previousStatus]).catch(()=>{});
        return res.status(422).json({error:error.message});
      }
      if(attemptId&&error instanceof EdmB2BPreflightError){
        try{await pool.query("DELETE FROM edm_b2b_send_attempts WHERE uuid=$1 AND state='attempting'",[attemptId]);return res.status(422).json({error:error.message});}catch{/* Preserve the attempt when the database outcome is unclear. */}
      }
      if(attemptId){
        const reason=error instanceof EdmB2BProviderError?error.message:"Sunucu sonucu doğrulayamadı.";
        const technical=technicalDetail(error);
        // General logs keep only the sanitized category line; provider wording stays in the admin-only attempt record.
        console.warn("[EDM send uncertain]",reason);
        await pool.query("UPDATE edm_b2b_send_attempts SET state='unknown',provider_status=$2,provider_detail=$3::jsonb WHERE uuid=$1",[attemptId,reason,JSON.stringify(technical)]).catch(()=>{});
        return res.status(502).json({error:"Gönderim sonucu kesinleşmedi. Tekrar göndermeyin. "+reason,uuid:attemptId,technical});
      }
      return res.status(500).json({error:"Fatura gönderimi başlatılamadı."});
    }finally{sending=false;}
  });
  // Read-only technical tools: build the exact LoadInvoice payload locally and
  // validate or download it. No EDM call, no attempt row, no new ETTN.
  const previewSchema=sendInputSchema.omit({confirmed:true}).extend({profile:z.enum(["TEMELFATURA","TICARIFATURA","EARSIVFATURA"]).optional()});
  const previewUuid="00000000-0000-4000-8000-000000000000";
  const buildPreview=async(id:string,body:unknown)=>{
    const input=previewSchema.safeParse(body),issuer=configuredIssuer();
    if(!orderIdPattern.test(id)||!input.success)return {ok:false as const,status:400,error:"Belge, ödeme, gönderim ve taşıyıcı bilgilerini kontrol edin."};
    if(!issuer)return {ok:false as const,status:409,error:"Satıcı resmi fatura bilgileri (EDM_B2B_ISSUER_JSON) tanımlı değil."};
    await ensureAttempts();
    const row=(await pool.query("SELECT o.id::text,o.user_id,o.order_number,o.created_at,o.status,o.payment_status,o.items,o.billing_details,o.total_amount,o.payment_method,o.checkout_trace,o.shipping_method,o.shipping_details,d.id AS draft_id,d.payload,d.total_minor,a.uuid::text AS attempt_uuid "+sourceSql+draftJoin+" LEFT JOIN edm_b2b_send_attempts a ON a.order_id=o.id::text WHERE o.id::text=$1 AND d.id IS NOT NULL AND "+nonFailed+" AND NOT EXISTS(SELECT 1 FROM b2b_invoices i WHERE "+invoiceMatch+")",[id])).rows[0];
    if(!row||row.payload?.calculationVersion!==2)return {ok:false as const,status:409,error:"Güncel hesaplama sürümünde kaydedilmiş ödenmiş sipariş taslağı gerekli."};
    // Reuse the recorded ETTN so the preview matches a guarded resend; otherwise a fixed preview value.
    const uuid=officialUuidValid(row.attempt_uuid)?row.attempt_uuid:previewUuid;
    const built=await prepareB2BInvoice(pool,row,id,input.data,issuer,uuid,false);
    return built.ok?{...built,uuid,preview:uuid===previewUuid,orderNumber:String(row.order_number)}:built;
  };
  app.post("/api/admin/edm/b2b-orders/:id/xml-check",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(activeMode()!=="production")return res.status(409).json({error:"Canlı EDM ortamı gerekli."});
    try{
      const built=await buildPreview(String(req.params.id),req.body);
      if(!built.ok)return res.status(built.status).json({error:built.error});
      const errors=built.issues.filter(i=>i.level==="error"),warnings=built.issues.filter(i=>i.level==="warning");
      return res.json({valid:errors.length===0,errors,warnings,profile:built.selectedProfile,uuid:built.uuid,previewUuid:built.preview,bytes:Buffer.byteLength(built.prepared.xml,"utf8"),base64Bytes:Buffer.from(built.prepared.xml,"utf8").toString("base64").length,checkedAt:new Date().toISOString(),scope:"Yerel UBL-TR şema sırası, GİB şematron kuralları, tutar ve internet satış alanları kontrol edildi. EDM'ye istek gönderilmedi."});
    }catch{return res.status(500).json({error:"XML doğrulaması tamamlanamadı."});}
  });
  app.post("/api/admin/edm/b2b-orders/:id/xml-download",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");res.set("X-Content-Type-Options","nosniff");
    if(activeMode()!=="production")return res.status(409).json({error:"Canlı EDM ortamı gerekli."});
    try{
      const built=await buildPreview(String(req.params.id),req.body);
      if(!built.ok)return res.status(built.status).json({error:built.error});
      res.set("Content-Type","application/xml; charset=utf-8");
      res.set("Content-Disposition",'attachment; filename="UBL-TR-TASLAK-'+built.orderNumber.replace(/[^A-Za-z0-9_-]/g,"").slice(0,60)+'.xml"');
      res.set("Content-Security-Policy","default-src 'none'; sandbox");
      return res.send(built.prepared.xml);
    }catch{return res.status(500).json({error:"XML hazırlanamadı."});}
  });
  // Read-only: GetInvoiceStatus, then exact-ETTN document lookup in active and
  // archived outgoing scopes. Reports whether a guarded resend is allowed.
  app.post("/api/admin/edm/b2b-orders/:id/edm-status",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    const id=String(req.params.id);
    if(activeMode()!=="production"||!orderIdPattern.test(id))return res.status(400).json({error:"Canlı ortam ve geçerli sipariş gerekli."});
    if(linking||sending)return res.status(429).json({error:"Başka bir belge işlemi devam ediyor."});
    linking=true;
    try{
      await ensureAttempts();
      const a=(await pool.query(`SELECT a.uuid::text,a.state,a.invoice_number,d.payload->>'profile' AS profile,${reviewSql("a.")} AS reviewable FROM edm_b2b_send_attempts a JOIN edm_official_drafts d ON d.id=a.draft_id WHERE a.order_id=$1`,[id])).rows[0];
      if(!a)return res.status(404).json({error:"Bu sipariş için kayıtlı EDM gönderim denemesi yok."});
      const checkedAt=new Date().toISOString();
      try{
        const s=await fetchProductionEdmStatus(a.uuid);
        return res.json({uuid:a.uuid,result:"found",status:s.status,number:s.number,resendAllowed:false,checkedAt,message:"EDM'de bu ETTN ile belge var. Tekrar göndermeyin; belgeyi bağlayın veya EDM portalında inceleyin."});
      }catch(e){
        if(!statusAbsent(e)){const r=e instanceof EdmB2BProviderError?e.message:"Durum sorgusu tamamlanamadı.";return res.status(502).json({uuid:a.uuid,result:"uncertain",resendAllowed:false,checkedAt,error:"EDM durumu kesinleşmedi. Tekrar göndermeyin. "+r});}
      }
      try{
        const doc=await fetchProductionEdmDocument(a.uuid,false,"XML",a.profile==="EARSIVFATURA"?"OUT-EARCHIVE":"OUT-EINVOICE",true);
        return res.json({uuid:a.uuid,result:"found",status:doc.status,number:doc.number,resendAllowed:false,checkedAt,message:"EDM belge listesinde bu ETTN bulundu. Tekrar göndermeyin."});
      }catch(e){
        if(e instanceof EdmB2BProviderError&&e.operation==="GetInvoice"&&e.reason==="DOCUMENT_EMPTY"){
          const allowed=a.reviewable===true&&a.state==="unknown"&&!a.invoice_number;
          return res.json({uuid:a.uuid,result:"absent",resendAllowed:allowed,checkedAt,message:"EDM durum sorgusu ve aktif/arşiv giden belge aramasında bu ETTN bulunamadı."+(allowed?" Yönetici onayıyla aynı ETTN ile güvenli yeniden gönderim yapılabilir; gönderim anında kontrol tekrarlanır.":" Kayıt durumu otomatik yeniden gönderime uygun değil.")});
        }
        const r=e instanceof EdmB2BProviderError?e.message:"Belge araması tamamlanamadı.";
        return res.status(502).json({uuid:a.uuid,result:"uncertain",resendAllowed:false,checkedAt,error:"EDM belge araması kesinleşmedi. Tekrar göndermeyin. "+r});
      }
    }catch{return res.status(500).json({error:"EDM durum sorgusu başlatılamadı."});}
    finally{linking=false;}
  });
  // Shared by the admin button and the automatic reconciliation. Read-only at
  // EDM: it never loads, sends or reissues an invoice.
  const reply=(status:number)=>({json:(body:Record<string,any>)=>({status,body})});
  const linkOfficialDocument=async(id:string,body:any):Promise<{status:number;body:Record<string,any>}>=>{
    const req={body},res={status:reply,json:reply(200).json};
    if(activeMode()!=="production"||req.body?.confirmed!==true)return res.status(400).json({error:"Canlı EDM ve açık bağlantı onayı gerekli."});
    const uuid=req.body?.uuid,archive=req.body?.archive;
    if(!orderIdPattern.test(id)||!officialUuidValid(uuid)||typeof archive!=="boolean")return res.status(400).json({error:"Geçerli ETTN ve arşiv seçimi gerekli."});
    if(linking||sending)return res.status(429).json({error:"Başka bir belge kontrolü devam ediyor."});
    linking=true;
    try{
      await ensureAttempts();
      const attempt=(await pool.query(`SELECT uuid::text,state,invoice_number,${reviewSql()} AS legacy FROM edm_b2b_send_attempts WHERE order_id=$1`,[id])).rows[0];
      // A document issued by hand in the EDM portal has its own ETTN. It may replace
      // an uncertain attempt only when that attempt's ETTN is confirmed absent at EDM.
      const replaceAttempt=req.body?.replaceAttempt===true&&!!attempt&&attempt.uuid.toLowerCase()!==uuid.toLowerCase();
      if(attempt&&attempt.uuid.toLowerCase()!==uuid.toLowerCase()&&!replaceAttempt)return res.status(409).json({error:"Bu sipariş için kayıtlı gönderim ETTN kullanın. EDM portalından elle kesilen belgeyi bağlamak için portal belgesi seçeneğini işaretleyin."});
      if(replaceAttempt&&(attempt.state!=="unknown"||attempt.invoice_number))return res.status(409).json({error:"Kayıtlı gönderim denemesi belirsiz durumda değil; portal belgesi bağlanmadı."});
      const row=(await pool.query("SELECT o.id::text,o.order_number,o.status,o.payment_status,o.total_amount,d.id AS draft_id,d.payload,d.total_minor "+sourceSql+draftJoin+" WHERE o.id::text=$1 AND d.id IS NOT NULL AND "+nonFailed+" AND NOT EXISTS(SELECT 1 FROM b2b_invoices i WHERE "+invoiceMatch+")",[id])).rows[0];
      if(!row)return res.status(409).json({error:"Ödenmiş ve taslağı olan, başka faturası bulunmayan sipariş gerekli."});
      if((await pool.query("SELECT 1 FROM edm_b2b_official_links WHERE order_id=$1 OR uuid=$2::uuid",[id,uuid])).rowCount)return res.status(409).json({error:"Sipariş veya ETTN zaten bir resmi belgeye bağlanmış."});
      const expected={orderNumber:row.order_number,taxId:row.payload?.recipient?.taxId,profile:row.payload?.profile,totalMinor:Number(row.total_minor)};
      // An invoice with excluded lines is smaller than its order.
      const orderTotalMinor=Number(row.payload?.orderTotalMinor??row.total_minor);
      if(minor(row.total_amount)!==orderTotalMinor)return res.status(409).json({error:"Sipariş tutarı taslakla eşleşmiyor."});
      const direction=expected.profile==="EARSIVFATURA"?"OUT-EARCHIVE":"OUT-EINVOICE";
      if(replaceAttempt&&!await missingAtEdm(attempt.uuid,expected.profile))return res.status(409).json({error:"Belirsiz denemenin ETTN'si EDM'de bulundu veya durumu kesinleşmedi. Mükerrer fatura riskine karşı portal belgesi bağlanmadı; EDM portalını kontrol edin."});
      let statusMessage="",statusNumber="",statusMissing=false;
      if(attempt){
        try{
          const provider=await fetchProductionEdmStatus(uuid);
          statusNumber=provider.number;
          statusMessage=" EDM durum: "+provider.status+(provider.number?" · "+provider.number:"")+".";
          await pool.query("UPDATE edm_b2b_send_attempts SET provider_status=$2,invoice_number=COALESCE(NULLIF($3,''),invoice_number) WHERE order_id=$1 AND uuid=$4::uuid",[id,provider.status,provider.number,uuid]);
          if(provider.status!=="SEND - SUCCEED")return res.status(409).json({error:"EDM belgesi henüz başarılı gönderim olarak doğrulanmadı."+statusMessage+" Tekrar fatura göndermeyin."});
        }catch(error){
          if(statusAbsent(error)){statusMissing=true;statusMessage=" EDM durum sorgusunda da kayıt bulunamadı (11017).";}
          else if(error instanceof EdmB2BProviderError)statusMessage=" Durum sorgusu: "+error.message;
          else throw error;
        }
      }
      let xml;
      try{xml=await fetchProductionEdmDocument(uuid,archive,"XML",direction,true);}
      catch(error){
        if(error instanceof EdmB2BProviderError&&error.reason==="DOCUMENT_EMPTY"){
          return res.status(409).json({canReview:statusMissing&&attempt?.legacy===true,error:"Bu ETTN ile aktif ve arşivlenmiş giden belgelerde fatura bulunamadı."+statusMessage+" EDM panelinde sipariş numarasını ve ETTN’yi kontrol edin. Sonuç netleşmeden tekrar göndermeyin."});
        }
        throw error;
      }
      const documentArchived=xml.archived;
      if((statusNumber&&statusNumber!==xml.number)||!verifyB2BOfficialXml(xml.bytes,xml,expected))return res.status(422).json({error:"EDM belgesinin başarılı gönderim durumu, sipariş referansı, alıcı, senaryo veya tutarı taslakla eşleşmedi. Bağlantı yapılmadı."});
      const pdf=await fetchProductionEdmDocument(uuid,documentArchived,"PDF",xml.scope);
      if(pdf.number!==xml.number||pdf.sender!==xml.sender||pdf.receiver!==xml.receiver||pdf.profile!==xml.profile||pdf.status!=="SEND - SUCCEED")return res.status(422).json({error:"PDF ve XML belge bilgileri eşleşmedi."});
      const db=await pool.connect();
      try{
        await db.query("BEGIN");
        const current=(await db.query("SELECT o.id::text,o.order_number,o.total_amount,d.id AS draft_id,d.payload,d.total_minor "+sourceSql+draftJoin+" WHERE o.id::text=$1 AND "+nonFailed+" AND NOT EXISTS(SELECT 1 FROM b2b_invoices i WHERE "+invoiceMatch+") FOR UPDATE OF o",[id])).rows[0];
        if(!current||current.draft_id!==row.draft_id||current.order_number!==expected.orderNumber||minor(current.total_amount)!==orderTotalMinor||Number(current.total_minor)!==expected.totalMinor||current.payload?.recipient?.taxId!==expected.taxId||current.payload?.profile!==expected.profile){await db.query("ROLLBACK");return res.status(409).json({error:"Sipariş veya taslak işlem sırasında değişti."});}
        const pendingAttempt=(await db.query("SELECT uuid::text,state FROM edm_b2b_send_attempts WHERE order_id=$1 FOR UPDATE",[id])).rows[0];
        const expectedAttempt=replaceAttempt?attempt.uuid:uuid;
        if(pendingAttempt&&(pendingAttempt.uuid.toLowerCase()!==expectedAttempt.toLowerCase()||(replaceAttempt&&pendingAttempt.state!=="unknown"))){await db.query("ROLLBACK");return res.status(409).json({error:"Kayıtlı gönderim ETTN değişti; belge bağlanmadı."});}
        const inserted=await db.query("INSERT INTO edm_b2b_official_links(order_id,draft_id,uuid,invoice_number,archive,pdf) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING order_id",[id,row.draft_id,uuid,xml.number,documentArchived,pdf.bytes]);
        if(!inserted.rowCount){await db.query("ROLLBACK");return res.status(409).json({error:"Belge zaten bağlanmış."});}
        if(replaceAttempt){
          // Close the uncertain attempt so no resend can ever be offered for this order.
          const closed=await db.query("UPDATE edm_b2b_send_attempts SET state='superseded',provider_status=$3 WHERE order_id=$1 AND uuid=$2 AND state='unknown' AND invoice_number IS NULL",[id,attempt.uuid,"EDM portalından kesilen "+xml.number+" numaralı belge bağlandı; bu deneme kapatıldı."]);
          if(closed.rowCount!==1){await db.query("ROLLBACK");return res.status(409).json({error:"Belirsiz deneme kapatılamadı; belge bağlanmadı."});}
        }
        await db.query("COMMIT");
        return res.json({linked:true,number:xml.number,uuid:xml.uuid});
      }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e;}finally{db.release();}
    }catch(error){const reason=error instanceof EdmB2BProviderError?error.message:"Yerel belge doğrulama veya kayıt hatası.";console.warn("[EDM document reconciliation]",reason);return res.status(502).json({error:"EDM belgesi doğrulanamadı. "+reason+" Tekrar fatura göndermeyin."});}
    finally{linking=false;}
  };
  app.post("/api/admin/edm/b2b-orders/:id/official-link",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    const r=await linkOfficialDocument(String(req.params.id),req.body);
    return res.status(r.status).json(r.body);
  });
  startOfficialLinkReconciler({
    pending:async()=>{
      await ensureAttempts();
      return (await pool.query("SELECT a.order_id,a.uuid::text,a.state "+
        "FROM edm_b2b_send_attempts a JOIN b2b_orders o ON o.id::text=a.order_id "+
        "WHERE a.state IN ('accepted','unknown') AND a.created_at>now()-interval '60 days' AND "+nonFailed+
        " AND NOT EXISTS(SELECT 1 FROM edm_b2b_official_links l WHERE l.order_id=a.order_id)"+
        " AND NOT EXISTS(SELECT 1 FROM b2b_invoices i WHERE "+invoiceMatch+") ORDER BY a.created_at DESC LIMIT 50")).rows;
    },
    link:(id,uuid)=>linkOfficialDocument(id,{uuid,archive:false,confirmed:true}),
  });
  app.get("/api/admin/edm/b2b-orders/:id/official-pdf",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");res.set("X-Content-Type-Options","nosniff");
    const id=String(req.params.id);
    if(activeMode()!=="production"||!orderIdPattern.test(id))return res.status(400).json({error:"Canlı belge isteği geçersiz."});
    try{
      await ensureLinks();
      const row=(await pool.query("SELECT l.pdf,l.uuid FROM edm_b2b_official_links l JOIN b2b_orders o ON o.id::text=l.order_id JOIN users u ON u.id=o.user_id AND u.role='b2b_customer' WHERE l.order_id=$1",[id])).rows[0];
      const bytes=row?.pdf instanceof Uint8Array?Buffer.from(row.pdf):null;
      if(!row||!bytes||bytes.subarray(0,5).toString()!=="%PDF-"||!officialUuidValid(row.uuid))return res.status(404).json({error:"Doğrulanmış resmi PDF bulunamadı."});
      res.set("Content-Type","application/pdf");res.set("Content-Disposition",'attachment; filename="EDM-'+row.uuid+'.pdf"');res.set("Content-Security-Policy","default-src 'none'; sandbox");
      return res.send(bytes);
    }catch{return res.status(500).json({error:"PDF alınamadı."});}
  });
  app.get("/api/admin/edm/drafts",admin,async(_req,res)=>{
    res.set("Cache-Control","private, no-store");
    try{await ensure();const {rows}=await pool.query("SELECT id,payload->'recipient'->>'name' AS recipient,payload->>'profile' AS profile,total_minor,created_at FROM edm_official_drafts WHERE payload->>'mode'=$1 ORDER BY created_at DESC LIMIT 100",[activeMode()]);return res.json({rows});}
    catch{return res.status(500).json({error:"Fatura taslakları alınamadı."});}
  });
  app.post("/api/admin/edm/drafts",admin,async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    const result=draftSchema.safeParse(req.body);
    if(!result.success)return res.status(400).json({error:"Alıcı bilgilerini ve ürün satırlarını kontrol edin. Bu ilk sürümde tam adet ve 1/10/20 KDV desteklenir."});
    const {requestId,...payload}=result.data;
    if(payload.mode!==activeMode())return res.status(409).json({error:"EDM ortamı değişti. Sayfayı yenileyin."});
    let net=0,tax=0;
    for(const line of payload.lines){const amount=line.quantity*line.unitMinor;net+=amount;tax+=Math.round(amount*line.vat/100);}
    if(!Number.isSafeInteger(net+tax)||net+tax>1000000000000)return res.status(400).json({error:"Taslak tutarı sınırı aşıldı."});
    try{
      await ensure();
      const {rows}=await pool.query("INSERT INTO edm_official_drafts(id,request_id,payload,net_minor,tax_minor,total_minor) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(request_id) DO NOTHING RETURNING id",[randomUUID(),requestId,JSON.stringify(payload),net,tax,net+tax]);
      if(rows[0])return res.status(201).json({id:rows[0].id,sent:false});
      const previous=await pool.query("SELECT id FROM edm_official_drafts WHERE request_id=$1 AND payload=$2::jsonb",[requestId,JSON.stringify(payload)]);
      if(!previous.rows[0])return res.status(409).json({error:"Taslak anahtarı farklı bir içerikle kullanılmış."});
      return res.json({id:previous.rows[0].id,sent:false});
    }catch{return res.status(500).json({error:"Fatura taslağı kaydedilemedi."});}
  });
}

function statusAbsent(e:unknown){
  return e instanceof EdmB2BProviderError&&e.operation==="GetInvoiceStatus"&&e.code==="SOAP_FAULT"&&e.providerCode==="11017";
}
async function missingAtEdm(uuid:string,profile:string){
  if(!["EARSIVFATURA","TEMELFATURA","TICARIFATURA"].includes(profile))return false;
  try{await fetchProductionEdmStatus(uuid);return false;}
  catch(e){if(!statusAbsent(e))return false;}
  try{await fetchProductionEdmDocument(uuid,false,"XML",profile==="EARSIVFATURA"?"OUT-EARCHIVE":"OUT-EINVOICE",true);return false;}
  catch(e){return e instanceof EdmB2BProviderError&&e.operation==="GetInvoice"&&e.reason==="DOCUMENT_EMPTY";}
}

// Admin-only technical record of an uncertain send. Sanitized provider text,
// no SOAP payload, credentials or session ID.
export function technicalDetail(error:unknown){
  const e=error instanceof EdmB2BProviderError?error:null;
  return {stage:e?.operation?(edmStageLabels[e.operation]||e.operation):"Sunucu",operation:e?.operation||null,category:e?.code||"UNKNOWN",providerCode:e?.providerCode||null,warningGroups:e?.reason||null,providerWarning:e?.detail||null,recordedAt:new Date().toISOString(),sendInvoiceReached:e?.operation==="SendInvoice"};
}
