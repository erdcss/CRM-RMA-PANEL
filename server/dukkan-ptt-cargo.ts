import type {Express,Request,RequestHandler,Response} from "express";
import type {Pool,PoolClient} from "pg";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {ADMIN_PAID_B2B_ORDER_SQL} from "./b2b-approved-order-filter";
import {decryptIntegrationSecret,encryptIntegrationSecret,integrationSecretsReady} from "./payment-config";
import {deleteParcel,normalizeBarcodeBase,pttBarcode,pttPhone,pttTrackingLink,trackParcel,uploadParcel,type PttCredentials,type PttOutcome,type PttSender} from "./ptt-cargo-client";

// dukkan_ptt_barcodes is a permanent ledger: a number is never handed out twice,
// not even after its shipment is cancelled or the range is changed.
export const PTT_CARGO_SCHEMA_SQL=[
 "CREATE TABLE IF NOT EXISTS dukkan_ptt_settings(store_id BIGINT PRIMARY KEY REFERENCES dukkan_stores(id),environment TEXT NOT NULL DEFAULT 'test' CHECK(environment IN ('test','production')),customer_id TEXT NOT NULL,password_enc TEXT NOT NULL,range_start TEXT NOT NULL,range_end TEXT NOT NULL,next_barcode TEXT NOT NULL,postal_cheque TEXT NOT NULL DEFAULT '',payment_code TEXT NOT NULL DEFAULT '',sender JSONB,updated_by INTEGER,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
 "CREATE TABLE IF NOT EXISTS dukkan_ptt_shipments(id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),environment TEXT NOT NULL,b2b_order_id TEXT,order_number TEXT NOT NULL DEFAULT '',request_key TEXT NOT NULL,parcel_no INTEGER NOT NULL DEFAULT 1,parcel_count INTEGER NOT NULL DEFAULT 1,recipient TEXT NOT NULL,phone TEXT NOT NULL,email TEXT NOT NULL DEFAULT '',city TEXT NOT NULL,district TEXT NOT NULL,address TEXT NOT NULL,weight_grams INTEGER NOT NULL,desi NUMERIC(10,2) NOT NULL,cod_amount NUMERIC(12,2) NOT NULL DEFAULT 0,barcode TEXT NOT NULL UNIQUE,reference TEXT NOT NULL DEFAULT '',file_name TEXT NOT NULL DEFAULT '',sender JSONB,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','created','failed','unknown','cancelled')),ptt_code TEXT NOT NULL DEFAULT '',ptt_message TEXT NOT NULL DEFAULT '',tracking JSONB,tracked_at TIMESTAMPTZ,created_by INTEGER,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(store_id,request_key,parcel_no))",
 // PTT weighs parcels at acceptance; both values are optional in its service.
 "ALTER TABLE dukkan_ptt_shipments ALTER COLUMN weight_grams DROP NOT NULL",
 "ALTER TABLE dukkan_ptt_shipments ALTER COLUMN desi DROP NOT NULL",
 "ALTER TABLE dukkan_ptt_shipments ADD COLUMN IF NOT EXISTS contents JSONB",
 "ALTER TABLE dukkan_ptt_shipments ADD COLUMN IF NOT EXISTS payment_code TEXT",
 "CREATE INDEX IF NOT EXISTS dukkan_ptt_shipments_list ON dukkan_ptt_shipments(store_id,id DESC)",
 "CREATE INDEX IF NOT EXISTS dukkan_ptt_shipments_order ON dukkan_ptt_shipments(b2b_order_id) WHERE b2b_order_id IS NOT NULL",
 "CREATE TABLE IF NOT EXISTS dukkan_ptt_barcodes(barcode12 TEXT PRIMARY KEY,store_id BIGINT NOT NULL,used_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
].join(";\n");

const fail=(message:string,status=400,code?:string):never=>{throw Object.assign(Error(message),{status,code:code??undefined});};
const line=(max:number)=>z.string().trim().max(max);
const base=z.string().transform(normalizeBarcodeBase).pipe(z.string().regex(/^\d{12}$/));
const senderSchema=z.object({name:line(100),address:line(255),city:line(30),district:line(30),phone:line(20),email:line(100).default(""),postalCode:line(10).default("")});
export const pttSettingsSchema=z.object({
 environment:z.enum(["test","production"]),customerId:z.string().trim().regex(/^\d{9,10}$/),password:z.string().trim().max(200).optional(),
 rangeStart:base,rangeEnd:base,nextBarcode:base.optional(),postalCheque:z.string().trim().regex(/^\d{0,8}$/).default(""),
 paymentCode:z.enum(["","MH","N","UA"]).default(""),sender:senderSchema.nullable().default(null)
});
export const pttShipmentSchema=z.object({
 requestKey:z.string().uuid(),orderId:z.string().trim().min(1).max(100).optional(),allowExtra:z.boolean().default(false),
 recipient:line(100).min(5),phone:line(30),email:z.union([z.literal(""),z.string().trim().email().max(100)]).default(""),
 city:line(100).min(3),district:line(100).min(3),address:line(255).min(5),
 parcels:z.coerce.number().int().min(1).max(20).default(1),weightGrams:z.coerce.number().int().min(1).max(500000),
 desi:z.coerce.number().min(0.01).max(9999),codAmount:z.coerce.number().min(0).max(999999).default(0)
});
export const pttOrderLabelSchema=z.object({parcels:z.coerce.number().int().min(1).max(20),weightGrams:z.coerce.number().int().min(1).max(500000).nullable().default(null),desi:z.coerce.number().min(0.01).max(9999).nullable().default(null)});
type Settings={environment:"test"|"production";customer_id:string;password_enc:string;range_start:string;range_end:string;next_barcode:string;postal_cheque:string;payment_code:""|"MH"|"N"|"UA";sender:PttSender|null};
const pad=(n:bigint)=>n.toString().padStart(12,"0");

/** Caller holds the settings row lock, so numbers are handed out one at a time. */
export async function allocatePttBarcodes(c:PoolClient,storeId:number,s:Pick<Settings,"range_end"|"next_barcode">,count:number):Promise<string[]>{
 const end=BigInt(s.range_end),result:string[]=[];let next=BigInt(s.next_barcode);
 while(result.length<count){
  if(next>end)fail("PTT barkod aralığı bitti. PTT'den yeni aralık alıp ayarlara girin.",409);
  const taken=await c.query("INSERT INTO dukkan_ptt_barcodes(barcode12,store_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING barcode12",[pad(next),storeId]);
  if(taken.rowCount??taken.rows.length)result.push(pttBarcode(pad(next)));
  next+=BigInt(1);
 }
 await c.query("UPDATE dukkan_ptt_settings SET next_barcode=$2 WHERE store_id=$1",[storeId,pad(next)]);
 return result;
}
function credentials(s:Settings,environment=s.environment):PttCredentials{
 const password=decryptIntegrationSecret(s.password_enc);
 if(!password)fail("Kayıtlı PTT şifresi okunamadı. Şifreyi PTT Ayarları bölümünden yeniden girin.",409);
 return {environment,customerId:s.customer_id,password};
}
const view=(r:any)=>({
 id:String(r.id),environment:r.environment,orderId:r.b2b_order_id,orderNumber:r.order_number,parcelNo:r.parcel_no,parcelCount:r.parcel_count,
 recipient:r.recipient,phone:r.phone,city:r.city,district:r.district,address:r.address,weightGrams:r.weight_grams,desi:r.desi===null?null:Number(r.desi),contents:r.contents??[],buyerPays:r.payment_code==="UA",codAmount:Number(r.cod_amount),
 barcode:r.barcode,reference:r.reference,sender:r.sender,status:r.status,message:r.ptt_message,tracking:r.tracking,trackedAt:r.tracked_at,createdAt:r.created_at,trackingUrl:pttTrackingLink(r.barcode)
});
type ContentLine={name:string;units:number};
/** What is in the order, in pieces, as printed on the label. */
export function orderContents(items:unknown):ContentLine[]{
 return (Array.isArray(items)?items:[]).slice(0,200).map((i:any)=>({name:String(i?.name||"").trim().slice(0,200),units:Number(i?.totalUnits)||Number(i?.quantity)*Number(i?.unitsPerBox||1)||0})).filter(i=>i.name);
}
/** The invoice's "who pays the freight" choice wins over the general setting. */
export function orderPaymentCode(payer:unknown,general:Settings["payment_code"]):Settings["payment_code"]{
 if(payer==="buyer")return "UA";
 return payer==="company"&&general==="UA"?"":general;
}
export function orderRecipient(order:any){
 const a=order.shipping_address?.addressLine?order.shipping_address:order.billing_details||{},t=(v:unknown)=>String(v??"").trim();
 const company=t(order.billing_details?.companyName),person=t(a.recipient);
 const r={recipient:(person.length>=5?person:[person,company].filter(Boolean).join(" · ")).slice(0,100),phone:t(a.phone)||t(order.billing_details?.phone),email:/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t(order.customer_email))?t(order.customer_email).slice(0,100):"",city:t(a.city),district:t(a.district),address:t(a.addressLine)};
 const missing=[r.recipient.length<5&&"alıcı adı",!pttPhone(r.phone)&&"telefon",r.city.length<3&&"il",r.district.length<3&&"ilçe",r.address.length<5&&"adres"].filter(Boolean);
 if(missing.length)fail("Siparişin teslimat bilgileri PTT için eksik veya geçersiz: "+missing.join(", ")+". Lojistik › Kargo › Yeni gönderi bölümünden düzelterek oluşturabilirsiniz.",409);
 if(r.address.length>255)fail("Teslimat adresi 255 karakterden uzun. Lojistik › Kargo › Yeni gönderi bölümünden kısaltarak oluşturun.",409);
 return r;
}
const CARGO_ORDER_SQL="("+ADMIN_PAID_B2B_ORDER_SQL+") AND shipping_method='cargo' AND COALESCE(fulfillment_status,'')<>'cancelled' AND LOWER(COALESCE(status,'')) NOT IN ('cancelled','canceled','cancel_requested')";
type Gateway={upload:typeof uploadParcel;remove:typeof deleteParcel;track:typeof trackParcel};
type Deps={ready:()=>Promise<Pool>;safe:(f:(req:Request,res:Response)=>Promise<unknown>)=>RequestHandler;store:(r:Request)=>number;manager:(r:Response)=>void;user:(r:Response)=>number;transaction:<T>(cb:(c:PoolClient)=>Promise<T>)=>Promise<T>;gateway?:Gateway};

export function registerDukkanPttCargo(app:Express,d:Deps){
 const root="/api/dukkan/stores/:storeId/ptt",ptt:Gateway=d.gateway??{upload:uploadParcel,remove:deleteParcel,track:trackParcel};
 const settings=async(db:Pool|PoolClient,sid:number,lock=false):Promise<Settings>=>(await db.query("SELECT * FROM dukkan_ptt_settings WHERE store_id=$1"+(lock?" FOR UPDATE":""),[sid])).rows[0]??fail("Önce PTT Ayarları bölümünü doldurun.",409);
 const platformAdmin=(res:Response)=>{if(!res.locals.dukkanAdmin)fail("B2B siparişleri için yönetici yetkisi gerekir.",403);};
 const shipmentId=(req:Request)=>z.coerce.number().int().positive().parse(req.params.shipmentId);

 app.get(root+"/settings",d.safe(async(req,res)=>{
  const db=await d.ready(),sid=d.store(req),manage=["owner","manager"].includes(String(res.locals.dukkanRole));
  const s=(await db.query("SELECT * FROM dukkan_ptt_settings WHERE store_id=$1",[sid])).rows[0] as Settings|undefined;
  res.setHeader("Cache-Control","private,no-store");
  if(!s)return res.json({configured:false,encryptionReady:integrationSecretsReady()});
  const summary={configured:true,encryptionReady:integrationSecretsReady(),environment:s.environment,codReady:Boolean(s.postal_cheque),remaining:Math.max(0,Number(BigInt(s.range_end)-BigInt(s.next_barcode))+1)};
  if(!manage)return res.json(summary);
  return res.json({...summary,customerId:s.customer_id,passwordSaved:true,rangeStart:s.range_start,rangeEnd:s.range_end,nextBarcode:s.next_barcode,postalCheque:s.postal_cheque,paymentCode:s.payment_code,sender:s.sender});
 }));
 app.put(root+"/settings",d.safe(async(req,res)=>{
  d.manager(res);const p=pttSettingsSchema.parse(req.body),sid=d.store(req);
  if(!integrationSecretsReady())fail("Şifrenin güvenli saklanması için sunucuda PAYMENT_SETTINGS_ENCRYPTION_KEY tanımlı olmalıdır.",503);
  if(BigInt(p.rangeEnd)<BigInt(p.rangeStart))fail("Barkod bitiş numarası başlangıçtan küçük olamaz.");
  const inRange=(v:string)=>BigInt(v)>=BigInt(p.rangeStart)&&BigInt(v)<=BigInt(p.rangeEnd);
  if(p.nextBarcode&&!inRange(p.nextBarcode))fail("Sıradaki barkod verilen aralığın içinde olmalıdır.");
  const s=p.sender?.name?p.sender:null;
  if(s&&(!s.address||!s.city||!s.district||!pttPhone(s.phone)))fail("Gönderici için adres, il, ilçe ve geçerli telefon gerekir.");
  await d.transaction(async c=>{
   const old=(await c.query("SELECT * FROM dukkan_ptt_settings WHERE store_id=$1 FOR UPDATE",[sid])).rows[0] as Settings|undefined;
   if(!old&&!p.password)fail("PTT web servis şifresini girin.");
   const secret=p.password?encryptIntegrationSecret(p.password):old!.password_enc;
   const next=p.nextBarcode??(old&&inRange(old.next_barcode)?old.next_barcode:p.rangeStart);
   await c.query("INSERT INTO dukkan_ptt_settings(store_id,environment,customer_id,password_enc,range_start,range_end,next_barcode,postal_cheque,payment_code,sender,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) ON CONFLICT(store_id) DO UPDATE SET environment=EXCLUDED.environment,customer_id=EXCLUDED.customer_id,password_enc=EXCLUDED.password_enc,range_start=EXCLUDED.range_start,range_end=EXCLUDED.range_end,next_barcode=EXCLUDED.next_barcode,postal_cheque=EXCLUDED.postal_cheque,payment_code=EXCLUDED.payment_code,sender=EXCLUDED.sender,updated_by=EXCLUDED.updated_by,updated_at=NOW()",[sid,p.environment,p.customerId,secret,p.rangeStart,p.rangeEnd,next,p.postalCheque,p.paymentCode,s?JSON.stringify(s):null,d.user(res)]);
  });
  res.json({ok:true});
 }));
 // Read-only query: nothing is created at PTT.
 app.post(root+"/settings/test",d.safe(async(req,res)=>{
  d.manager(res);const db=await d.ready(),s=await settings(db,d.store(req));
  const r=await ptt.track(credentials(s),pttBarcode(s.range_start));
  res.json({environment:s.environment,code:r.code,message:r.message||"PTT açıklama göndermedi."});
 }));

 app.get(root+"/orders",d.safe(async(req,res)=>{
  platformAdmin(res);const db=await d.ready(),sid=d.store(req),q=String(req.query.q||"").trim().slice(0,80);
  const environment=(await settings(db,sid)).environment;
  const rows=(await db.query("SELECT id::text AS id,order_number,customer_email,shipping_address,billing_details,created_at,(SELECT COUNT(*)::int FROM dukkan_ptt_shipments s WHERE s.b2b_order_id=o.id::text AND s.environment=$1 AND s.status IN ('pending','created','unknown')) AS shipments FROM b2b_orders o WHERE "+CARGO_ORDER_SQL+" AND ($2='' OR concat_ws(' ',order_number,customer_email,shipping_address->>'recipient',billing_details->>'companyName') ILIKE '%'||$2||'%') ORDER BY created_at DESC LIMIT 100",[environment,q])).rows;
  res.setHeader("Cache-Control","private,no-store");
  res.json(rows.map(r=>{const a=r.shipping_address||{},b=r.billing_details||{};return {id:r.id,orderNumber:r.order_number||"",company:b.companyName||"",recipient:a.recipient||b.companyName||"",phone:a.phone||"",email:r.customer_email||"",city:a.city||"",district:a.district||"",address:a.addressLine||"",createdAt:r.created_at,shipments:r.shipments};}));
 }));

 app.get(root+"/shipments",d.safe(async(req,res)=>{
  const db=await d.ready(),q=String(req.query.q||"").trim().slice(0,80);
  const rows=(await db.query("SELECT * FROM dukkan_ptt_shipments WHERE store_id=$1 AND ($2='' OR concat_ws(' ',barcode,order_number,recipient,phone,city) ILIKE '%'||$2||'%') ORDER BY id DESC LIMIT 200",[d.store(req),q])).rows;
  res.setHeader("Cache-Control","private,no-store");res.json(rows.map(view));
 }));

 const save=async(db:Pool,row:any,o:PttOutcome)=>{
  const status=o.result==="accepted"?"created":o.result==="unknown"||row.was_unknown?"unknown":"failed";
  return (await db.query("UPDATE dukkan_ptt_shipments SET status=$2,ptt_code=$3,ptt_message=$4,updated_at=NOW() WHERE id=$1 RETURNING *",[row.id,status,o.code,o.message.slice(0,500)])).rows[0];
 };
 const send=async(db:Pool,row:any,s:Settings)=>{
  const fileName=("CLK-"+row.id+"-"+Date.now()).slice(0,50);
  await db.query("UPDATE dukkan_ptt_shipments SET file_name=$2 WHERE id=$1",[row.id,fileName]);
  const outcome=await ptt.upload(credentials(s,row.environment),fileName,{recipient:row.recipient,phone:row.phone,email:row.email,address:row.address,city:row.city,district:row.district,weightGrams:row.weight_grams,desi:row.desi===null?null:Number(row.desi),barcode:row.barcode,reference:row.reference,codAmount:Number(row.cod_amount),postalCheque:s.postal_cheque,paymentCode:row.payment_code??s.payment_code},row.sender);
  return save(db,row,outcome);
 };
 const invoiceShipping=async(db:Pool|PoolClient,sid:number,orderId:string)=>(await db.query("SELECT package_count,shipping_cost_payer FROM dukkan_invoices WHERE store_id=$1 AND b2b_order_id=$2 AND status='posted' ORDER BY id DESC LIMIT 1",[sid,orderId])).rows[0] as {package_count:number|null;shipping_cost_payer:string|null}|undefined;
 type Parcels={requestKey:string;orderId:string|null;orderNumber:string;parcels:number;recipient:string;phone:string;email:string;city:string;district:string;address:string;weightGrams:number|null;desi:number|null;codAmount:number;contents:ContentLine[];paymentCode:string;actor:number};
 const insertParcels=async(c:PoolClient,sid:number,s:Settings,p:Parcels)=>{
  const barcodes=await allocatePttBarcodes(c,sid,s,p.parcels),rows:any[]=[];
  for(let i=0;i<barcodes.length;i++){
   const r=(await c.query("INSERT INTO dukkan_ptt_shipments(store_id,environment,b2b_order_id,order_number,request_key,parcel_no,parcel_count,recipient,phone,email,city,district,address,weight_grams,desi,cod_amount,barcode,sender,created_by,contents,payment_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20::jsonb,$21) RETURNING *",[sid,s.environment,p.orderId,p.orderNumber,p.requestKey,i+1,p.parcels,p.recipient,p.phone,p.email,p.city,p.district,p.address,p.weightGrams,p.desi,p.codAmount,barcodes[i],s.sender?JSON.stringify(s.sender):null,p.actor,JSON.stringify(p.contents),p.paymentCode])).rows[0];
   rows.push((await c.query("UPDATE dukkan_ptt_shipments SET reference=$2 WHERE id=$1 RETURNING *",[r.id,((p.orderNumber||"DUKKAN")+"-"+r.id).slice(-100)])).rows[0]);
  }
  return rows;
 };
 app.post(root+"/shipments",d.safe(async(req,res)=>{
  const p=pttShipmentSchema.parse(req.body),sid=d.store(req),db=await d.ready();
  if(!pttPhone(p.phone))fail("Alıcı telefonu geçerli değil. Örnek: 05xx xxx xx xx");
  if(p.orderId)platformAdmin(res);
  if(p.codAmount>0&&p.parcels>1)fail("Kapıda ödemeli gönderi tek koli olarak oluşturulmalıdır; tutar her kolide ayrı tahsil edilir.");
  const {rows,s,fresh}=await d.transaction(async c=>{
   const s=await settings(c,sid,true);
   const previous=(await c.query("SELECT * FROM dukkan_ptt_shipments WHERE store_id=$1 AND request_key=$2 ORDER BY parcel_no",[sid,p.requestKey])).rows;
   if(previous.length)return {rows:previous,s,fresh:false};
   credentials(s);
   if(p.codAmount>0&&!s.postal_cheque)fail("Kapıda ödeme için PTT Ayarları bölümüne Posta Çeki hesap numarasını girin.");
   let orderNumber="",contents:ContentLine[]=[],paymentCode=s.payment_code;
   if(p.orderId){
    const order=(await c.query("SELECT order_number,items FROM b2b_orders WHERE id::text=$1 AND "+CARGO_ORDER_SQL+" FOR UPDATE",[p.orderId])).rows[0]??fail("Sipariş kargoya uygun değil: ödemesi onaylı ve kargo teslimatlı olmalıdır.",409);
    orderNumber=String(order.order_number||"");contents=orderContents(order.items);
    paymentCode=orderPaymentCode((await invoiceShipping(c,sid,p.orderId))?.shipping_cost_payer,s.payment_code);
    const existing=await c.query("SELECT barcode FROM dukkan_ptt_shipments WHERE b2b_order_id=$1 AND environment=$2 AND status IN ('pending','created','unknown') LIMIT 1",[p.orderId,s.environment]);
    if(existing.rows.length&&!p.allowExtra)fail("Bu sipariş için zaten PTT gönderisi var ("+existing.rows[0].barcode+").",409);
   }
   return {rows:await insertParcels(c,sid,s,{...p,requestKey:p.requestKey,orderId:p.orderId??null,orderNumber,contents,paymentCode,actor:d.user(res)}),s,fresh:true};
  });
  if(!fresh)return res.json(rows.map(view));
  const done:any[]=[];
  for(const row of rows)done.push(await send(db,row,s));
  return res.status(201).json(done.map(view));
 }));
 // Take the row before calling PTT, so that a double click sends one request.
 const claim=async(db:Pool,sid:number,id:number,from:string)=>(await db.query("WITH old AS (SELECT id,status FROM dukkan_ptt_shipments WHERE id=$1 AND store_id=$2 AND ("+from+" OR (status='pending' AND updated_at<NOW()-INTERVAL '3 minutes')) FOR UPDATE) UPDATE dukkan_ptt_shipments s SET status='pending',updated_at=NOW() FROM old WHERE s.id=old.id RETURNING s.*,old.status AS old_status",[id,sid])).rows[0]??fail("Gönderi bu işlem için uygun durumda değil. Listeyi yenileyin.",409);

 // Order screen: one click assigns barcodes, registers them at PTT and returns the labels.
 const activeParcels=async(db:Pool|PoolClient,orderId:string,environment:string)=>(await db.query("SELECT * FROM dukkan_ptt_shipments WHERE b2b_order_id=$1 AND environment=$2 AND status<>'cancelled' ORDER BY id",[orderId,environment])).rows;
 app.get(root+"/orders/:orderId/label",d.safe(async(req,res)=>{
  platformAdmin(res);const db=await d.ready(),sid=d.store(req),orderId=String(req.params.orderId);
  res.setHeader("Cache-Control","private,no-store");
  const s=(await db.query("SELECT * FROM dukkan_ptt_settings WHERE store_id=$1",[sid])).rows[0] as Settings|undefined;
  if(!s)return res.json({configured:false});
  const invoice=await invoiceShipping(db,sid,orderId),rows=await activeParcels(db,orderId,s.environment);
  const eligible=(await db.query("SELECT 1 FROM b2b_orders WHERE id::text=$1 AND "+CARGO_ORDER_SQL,[orderId])).rows.length>0;
  return res.json({configured:true,environment:s.environment,eligible,parcels:invoice?.package_count??null,buyerPays:orderPaymentCode(invoice?.shipping_cost_payer,s.payment_code)==="UA",shipments:rows.map(view)});
 }));
 app.post(root+"/orders/:orderId/label",d.safe(async(req,res)=>{
  platformAdmin(res);const p=pttOrderLabelSchema.parse(req.body),db=await d.ready(),sid=d.store(req),orderId=String(req.params.orderId);
  const {rows,s,fresh}=await d.transaction(async c=>{
   const s=await settings(c,sid,true);credentials(s);
   const order=(await c.query("SELECT order_number,customer_email,shipping_address,billing_details,items FROM b2b_orders WHERE id::text=$1 AND "+CARGO_ORDER_SQL+" FOR UPDATE",[orderId])).rows[0]??fail("Sipariş kargoya uygun değil: ödemesi onaylı ve kargo teslimatlı olmalıdır.",409);
   const existing=await activeParcels(c,orderId,s.environment);
   if(existing.some(r=>String(r.store_id)!==String(sid)))fail("Bu siparişin PTT gönderisi başka mağazada oluşturulmuş.",409);
   // PTT stored none of the refused parcels, so a changed count or weight may start over.
   const refused=existing.length>0&&existing.every(r=>r.status==="failed");
   if(existing.length&&!refused)return {rows:existing,s,fresh:false};
   if(refused)await c.query("UPDATE dukkan_ptt_shipments SET status='cancelled',updated_at=NOW() WHERE id=ANY($1::bigint[])",[existing.map(r=>r.id)]);
   const payer=(await invoiceShipping(c,sid,orderId))?.shipping_cost_payer;
   return {rows:await insertParcels(c,sid,s,{...p,...orderRecipient(order),requestKey:randomUUID(),orderId,orderNumber:String(order.order_number||""),codAmount:0,contents:orderContents(order.items),paymentCode:orderPaymentCode(payer,s.payment_code),actor:d.user(res)}),s,fresh:true};
  });
  const done:any[]=[];
  for(const row of rows){
   if(fresh)done.push(await send(db,row,s));
   else if(["failed","unknown"].includes(row.status)||(row.status==="pending"&&Date.now()-new Date(row.updated_at).getTime()>200_000))done.push(await send(db,{...await claim(db,sid,Number(row.id),"status IN ('failed','unknown')"),was_unknown:row.status!=="failed"},s));
   else done.push(row);
  }
  return res.json(done.map(view));
 }));
 app.post(root+"/shipments/:shipmentId/retry",d.safe(async(req,res)=>{
  const db=await d.ready(),sid=d.store(req),id=shipmentId(req),s=await settings(db,sid);credentials(s);
  const {newBarcode}=z.object({newBarcode:z.boolean().default(false)}).parse(req.body??{});
  let row=await claim(db,sid,id,newBarcode?"status='failed'":"status IN ('failed','unknown')");
  if(newBarcode)row={...row,...await d.transaction(async c=>{
   const [barcode]=await allocatePttBarcodes(c,sid,await settings(c,sid,true),1);
   return (await c.query("UPDATE dukkan_ptt_shipments SET barcode=$2 WHERE id=$1 RETURNING *",[id,barcode])).rows[0];
  }).catch(async error=>{await db.query("UPDATE dukkan_ptt_shipments SET status='failed' WHERE id=$1",[id]);throw error;})};
  // An unconfirmed parcel may already exist at PTT, so a refusal does not prove that it is absent.
  res.json(view(await send(db,{...row,was_unknown:row.old_status!=="failed"},s)));
 }));
 app.post(root+"/shipments/:shipmentId/cancel",d.safe(async(req,res)=>{
  const db=await d.ready(),sid=d.store(req),id=shipmentId(req),s=await settings(db,sid),c=credentials(s);
  const row=await claim(db,sid,id,"status IN ('created','failed','unknown')");
  const set=async(status:string,message:string)=>(await db.query("UPDATE dukkan_ptt_shipments SET status=$2,ptt_message=$3,updated_at=NOW() WHERE id=$1 RETURNING *",[id,status,message.slice(0,500)])).rows[0];
  if(row.old_status==="failed")return res.json(view(await set("cancelled","PTT'ye kaydedilmeden iptal edildi.")));
  const o=await ptt.remove({...c,environment:row.environment},row.file_name,row.barcode);
  if(o.result!=="accepted"){
   await set(row.old_status==="created"&&o.result==="rejected"?"created":"unknown",row.old_status==="created"&&o.result==="rejected"?row.ptt_message:o.message);
   fail("PTT iptali onaylamadı: "+o.message,502);
  }
  return res.json(view(await set("cancelled",o.message)));
 }));
 app.post(root+"/shipments/:shipmentId/track",d.safe(async(req,res)=>{
  const db=await d.ready(),sid=d.store(req),id=shipmentId(req),s=await settings(db,sid);
  const row=(await db.query("SELECT * FROM dukkan_ptt_shipments WHERE id=$1 AND store_id=$2",[id,sid])).rows[0]??fail("Gönderi bulunamadı.",404);
  const t=await ptt.track(credentials(s,row.environment),row.barcode);
  // PTT movements also prove that an unconfirmed upload was stored.
  res.json(view((await db.query("UPDATE dukkan_ptt_shipments SET tracking=$2::jsonb,tracked_at=NOW(),status=CASE WHEN $3::boolean AND status='unknown' THEN 'created' ELSE status END WHERE id=$1 RETURNING *",[id,JSON.stringify(t),t.found])).rows[0]));
 }));
}
