import {normalizeShippingCost,normalizeShippingCarrier,type ShippingCostInput} from "../shared/dukkan-shipping-cost";
import {SHIPPING_COST_DRAFT_SCHEMA_SQL} from "./dukkan-shipping-cost-schema";
import type {Pool,PoolClient} from "pg";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {freightIdSchema,resolveFreightSelection} from "./dukkan-logistics";
import {syncDukkanToB2B} from "./dukkan-b2b-sync";

export const SALES_DRAFT_SCHEMA_SQL=`
 CREATE TABLE IF NOT EXISTS dukkan_sales_drafts(
   id UUID PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),
   party_id BIGINT, party_hint TEXT, document_date DATE, shipping_type TEXT,
   lines JSONB NOT NULL DEFAULT '[]'::jsonb,
   subtotal NUMERIC(18,2) NOT NULL DEFAULT 0, tax_total NUMERIC(18,2) NOT NULL DEFAULT 0,
   grand_total NUMERIC(18,2) NOT NULL DEFAULT 0,
   status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','posted','discarded')),
   revision INTEGER NOT NULL DEFAULT 0, source_key TEXT UNIQUE,
   invoice_id BIGINT REFERENCES dukkan_invoices(id),
   created_by INTEGER REFERENCES users(id), updated_by INTEGER REFERENCES users(id),
   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 );
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'sale' CHECK(kind IN ('sale','purchase'));
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS package_count INTEGER CHECK(package_count>0 AND package_count<=999999);
 ${SHIPPING_COST_DRAFT_SCHEMA_SQL}
 CREATE INDEX IF NOT EXISTS dukkan_sales_drafts_store_idx ON dukkan_sales_drafts(store_id,status,updated_at DESC);
`;
const recordId=z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const qty=z.coerce.number().finite().positive().max(999999999).refine(n=>Math.abs(n*1000-Math.round(n*1000))<0.00001);
const price=z.coerce.number().finite().min(0).max(999999999).refine(n=>Math.abs(n*100-Math.round(n*100))<0.00001);
export const draftLineSchema=z.object({
 productId:recordId.nullable(),sourceLabel:z.string().trim().max(500).default(""),
 quantity:qty,unitPrice:price,taxRate:z.coerce.number().finite().min(0).max(100)
});
export const draftSchema=z.object({kind:z.enum(['sale','purchase']).default('sale'),partyId:recordId.nullable(),partyHint:z.string().trim().max(200).default(""),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),shippingType:z.string().trim().max(80).default(""),packageCount:z.number().int().positive().max(999999).nullable().optional(),freightCompanyId:freightIdSchema,shippingCostPayer:z.unknown().optional(),shippingCostAmount:z.unknown().optional(),shippingCarrierName:z.unknown().optional(),lines:z.array(draftLineSchema).max(200)});
export type DraftData=z.infer<typeof draftSchema>;
export const draftIdSchema=z.string().uuid();
const money=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export const draftTotals=(lines:DraftData["lines"])=>{
 let subtotal=0,taxTotal=0;
 for(const line of lines){const net=money(line.quantity*money(line.unitPrice)),vat=money(net*line.taxRate/100);subtotal+=net;taxTotal+=vat;}
 return {subtotal:money(subtotal),taxTotal:money(taxTotal),grandTotal:money(subtotal+taxTotal)};
};
const fail=(message:string,status=409):never=>{throw Object.assign(new Error(message),{status});};
export async function listSalesDrafts(db:Pool|PoolClient,storeId:number,kind:'sale'|'purchase'='sale'){
 const result=await db.query("SELECT d.*,COALESCE(p.name,d.party_hint,'Cari seçilmedi') AS party_name,(SELECT COUNT(*) FROM jsonb_array_elements(d.lines) AS l(item) LEFT JOIN dukkan_products dp ON dp.id::text=l.item->>'productId' AND dp.store_id=d.store_id AND dp.deleted_at IS NULL AND dp.archived_at IS NULL WHERE dp.id IS NULL)::int AS unmatched_count FROM dukkan_sales_drafts d LEFT JOIN dukkan_parties p ON p.id=d.party_id AND p.store_id=d.store_id WHERE d.store_id=$1 AND d.status='draft' AND d.kind=$2 ORDER BY d.updated_at DESC,d.id LIMIT 500",[storeId,kind]);
 return result.rows;
}
export async function saveSalesDraft(c:PoolClient,storeId:number,actor:number,data:DraftData,draftId?:string,revision?:number){
 if(data.partyId!==null){
  const found=await c.query("SELECT id FROM dukkan_parties WHERE store_id=$1 AND id=$2 AND type IN ($3,'both')",[storeId,data.partyId,data.kind==='purchase'?'supplier':'customer']);
  if(!found.rowCount)fail("Seçilen cari bu mağazada veya uygun cari türünde bulunamadı.");
 }
 const ids=[...new Set(data.lines.flatMap(l=>l.productId===null?[]:[l.productId]))];
 if(ids.length){
  const found=await c.query("SELECT id FROM dukkan_products WHERE store_id=$1 AND id=ANY($2::bigint[]) AND deleted_at IS NULL AND archived_at IS NULL",[storeId,ids]);
  if(found.rows.length!==ids.length)fail("Bazı ürünler artık bu mağazanın aktif ürün listesinde değil. Ürünleri tekrar seçin.");
 }
 const previous=draftId?(await c.query("SELECT freight_company_id,freight_snapshot,shipping_type,shipping_cost_payer,shipping_cost_amount,shipping_carrier_name FROM dukkan_sales_drafts WHERE store_id=$1 AND id=$2",[storeId,draftId])).rows[0]:undefined;
 const freight=await resolveFreightSelection(c,storeId,data.kind,data.shippingType,data.freightCompanyId,previous);
 const shippingCost=normalizeShippingCost(data.kind,data.shippingType,data,{previous});
 const carrier=normalizeShippingCarrier(data.kind,data.shippingType,data.shippingCarrierName,previous);
 const t=draftTotals(data.lines),args=[storeId,data.partyId,data.partyHint||null,data.date,data.shippingType||null,JSON.stringify(data.lines),t.subtotal,t.taxTotal,t.grandTotal,actor];
 if(draftId){
  const r=await c.query("UPDATE dukkan_sales_drafts SET party_id=$2,party_hint=$3,document_date=$4,shipping_type=$5,lines=$6::jsonb,subtotal=$7,tax_total=$8,grand_total=$9,updated_by=$10,updated_at=NOW(),revision=revision+1,package_count=$13,freight_company_id=$15,freight_snapshot=$16::jsonb,shipping_cost_payer=$17,shipping_cost_amount=$18,shipping_carrier_name=$19 WHERE store_id=$1 AND id=$11 AND revision=$12 AND status='draft' AND kind=$14 RETURNING *",[...args,draftId,revision,data.shippingType?data.packageCount??null:null,data.kind,freight.id,JSON.stringify(freight.snapshot),shippingCost.payer,shippingCost.amount,carrier]);
  if(!r.rowCount)fail("Taslak değişmiş veya kapatılmış. Listeyi yenileyin.");return r.rows[0];
 }
 const r=await c.query("INSERT INTO dukkan_sales_drafts(store_id,party_id,party_hint,document_date,shipping_type,lines,subtotal,tax_total,grand_total,created_by,updated_by,id,package_count,kind,freight_company_id,freight_snapshot,shipping_cost_payer,shipping_cost_amount,shipping_carrier_name) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18) RETURNING *",[...args,randomUUID(),data.shippingType?data.packageCount??null:null,data.kind,freight.id,JSON.stringify(freight.snapshot),shippingCost.payer,shippingCost.amount,carrier]);
 return r.rows[0];
}
export async function discardSalesDraft(c:PoolClient,storeId:number,actor:number,id:string,revision:number,kind:'sale'|'purchase'='sale'){
 const r=await c.query("UPDATE dukkan_sales_drafts SET status='discarded',revision=revision+1,updated_by=$3,updated_at=NOW() WHERE store_id=$1 AND id=$2 AND revision=$4 AND status='draft' AND kind=$5 RETURNING id",[storeId,id,actor,revision,kind]);
 if(!r.rowCount)fail("Taslak değişmiş veya kapatılmış. Listeyi yenileyin.");return {ok:true};
}
export async function lockDraftForPosting(c:PoolClient,storeId:number,id:string,revision:number,invoice:ShippingCostInput & {partyId:number;kind:string;date?:string;shippingType?:string;packageCount?:number|null;freightCompanyId?:number|null;lines:Array<{productId:number;quantity:number;unitPrice:number;taxRate:number}>}){
 const row=(await c.query("SELECT *,document_date::text AS date_text FROM dukkan_sales_drafts WHERE store_id=$1 AND id=$2 FOR UPDATE",[storeId,id])).rows[0];
 if(!row)fail("Taslak bulunamadı.",404);
 if(row.kind!==invoice.kind)fail("Taslak fatura türü uyuşmuyor.");
 if(row.status==="posted"&&row.invoice_id){
  const existing=(await c.query("SELECT * FROM dukkan_invoices WHERE store_id=$1 AND id=$2",[storeId,row.invoice_id])).rows[0];
  if(existing)return {existing};
  fail("Taslağın fatura bağlantısı kontrol edilmeli.");
 }
 if(row.status!=="draft"||Number(row.revision)!==revision)fail("Taslak değişmiş veya kapatılmış. Listeyi yenileyin.");
 const canonical=(ls:any[])=>ls.map(l=>[Number(l.productId),Number(l.quantity),Number(l.unitPrice),Number(l.taxRate)]);
 if(!["sale","purchase"].includes(invoice.kind)||!row.party_id||Number(row.party_id)!==invoice.partyId||String(row.date_text||"")!==String(invoice.date||"")||String(row.shipping_type||"")!==String(invoice.shippingType||"")||Number(row.package_count||0)!==Number(invoice.packageCount||0)||Number(row.freight_company_id||0)!==Number(invoice.freightCompanyId||0)||!Array.isArray(row.lines)||row.lines.some((l:any)=>l.productId===null)||JSON.stringify(canonical(row.lines))!==JSON.stringify(canonical(invoice.lines)))fail("Taslak ile fatura kalemleri eşleşmiyor. Önce taslağı kaydedin.");
 const cost=normalizeShippingCost(invoice.kind,invoice.shippingType,invoice,{required:true});
 if(normalizeShippingCarrier(invoice.kind,invoice.shippingType,invoice.shippingCarrierName,row)!==(row.shipping_carrier_name??null)||cost.payer!==(row.shipping_cost_payer??null)||cost.amount!==(row.shipping_cost_amount==null?null:String(row.shipping_cost_amount)))fail("Taslak nakliye bilgileri değişmiş. Önce taslağı kaydedin.");
 return {existing:null,freight:{freight_company_id:row.freight_company_id,freight_snapshot:row.freight_snapshot}};
}
export async function markDraftPosted(c:PoolClient,storeId:number,id:string,invoiceId:string|number,actor:number){
 const r=await c.query("UPDATE dukkan_sales_drafts SET status='posted',invoice_id=$3,updated_by=$4,updated_at=NOW(),revision=revision+1 WHERE store_id=$1 AND id=$2 AND status='draft' RETURNING id",[storeId,id,invoiceId,actor]);
 if(!r.rowCount)fail("Taslak faturaya dönüştürülemedi.");
}
const normalize=(v:unknown)=>String(v??"").trim().toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu,"").replace(/ı/g,"i").replace(/[^a-z0-9]+/g," ").trim();
// User-supplied 9 December screenshot. Quantities/prices are transcribed as displayed.
// Blurred labels remain source hints and are never fuzzy-matched to stock cards.
const requestedRows:Array<{label:string;qty:number;price:number;match?:string;sku?:string;requiredWords?:string[]}>= [
 {label:"CVS DN-3033 AYAK ALTI ISITICI",qty:8,price:450,sku:"DN-3033",requiredWords:["cvs","ayak","isitici"]},
 {label:"TANER … ÇİFT TELLİ (görsel satır 2)",qty:1,price:1750},
 {label:"TANER IZGARA STANDART",qty:3,price:1400,match:"TANER IZGARA STANDART"},
 {label:"TANER MASA BOY IZGARA",qty:2,price:1550,match:"TANER MASA BOY IZGARA"},
 {label:"WORLDSTAR DİK SÜPÜRGE (adı kontrol edin)",qty:4,price:1450},
 {label:"CVS PULSAR FAN ISITICI",qty:8,price:850,match:"CVS PULSAR FAN ISITICI"},
 {label:"ÇELİK KETIL (marka/model okunamadı, satır 7)",qty:36,price:350},
 {label:"ÇELİK ÇAY MAKİNESİ (marka/model kontrolü, satır 8)",qty:12,price:850},
 {label:"GOLD ORION EL FENERİ (adı kontrol edin)",qty:10,price:350},
 {label:"GÜNEŞ PANELLİ FENER (marka/model kontrolü, satır 10)",qty:10,price:350},
 {label:"SOLAR LAMBA 20W (marka/model kontrolü, satır 11)",qty:10,price:350},
 {label:"TOST MAKİNESİ (kırmızı, marka/model kontrolü, satır 12)",qty:4,price:950},
 {label:"LİDER TOST MAKİNESİ",qty:4,price:850,match:"LİDER TOST MAKİNESİ"},
 {label:"CVS BEYZADE TOST MAKİNESİ",qty:4,price:1100,match:"CVS BEYZADE TOST MAKİNESİ"},
 {label:"KATMER SACI (marka/model kontrolü, satır 15)",qty:5,price:1450},
 {label:"AWOX SOLEY TOST MAKİNESİ",qty:2,price:650,match:"AWOX SOLEY TOST MAKİNESİ"},
 {label:"STANDART ŞOFBEN (marka/model kontrolü, satır 17)",qty:5,price:1150},
 {label:"RUBENİS BASTON ŞEMSİYE",qty:24,price:200,match:"RUBENİS BASTON ŞEMSİYE"},
 {label:"RUBENİS BÜYÜK ŞEMSİYE (adı kontrol edin)",qty:24,price:2000},
];
export async function seedRequestedSalesDraft(db:Pool){
 const c=await db.connect();
 try{
  await c.query("BEGIN");
  const source="requested-sales-draft-20261209-082054";
  await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",[source]);
  const prior=(await c.query("SELECT id,status,store_id,party_id,revision FROM dukkan_sales_drafts WHERE source_key=$1 FOR UPDATE",[source])).rows[0];
  if(prior){
   if(prior.status==="draft"&&prior.party_id===null&&Number(prior.revision)===0){
    // Accept a complete name as a separate phrase in an existing customer card
    // (e.g. a company suffix); never fuzzy-match or create a second customer.
    const all=(await c.query("SELECT id,name FROM dukkan_parties WHERE store_id=$1 AND type IN ('customer','both')",[prior.store_id])).rows;
    const matches=all.filter(p=>["cuma akbulut","cuma akabulut"].some(name=>(" "+normalize(p.name)+" ").includes(" "+name+" ")));
    if(matches.length===1){
     await c.query("UPDATE dukkan_sales_drafts SET party_id=$2,updated_at=NOW() WHERE id=$1 AND party_id IS NULL AND revision=0 AND status='draft'",[prior.id,matches[0].id]);
     await c.query("COMMIT");return {result:"saved_party_link",id:prior.id,partyMatched:true};
    }
    await c.query("COMMIT");return {result:"saved_party_pending",id:prior.id,partyMatched:false,customerMatches:matches.length};
   }
   await c.query("COMMIT");return {result:"already_saved",id:prior.id,status:prior.status,partyMatched:prior.party_id!==null};
  }
  const stores=(await c.query("SELECT id,name FROM dukkan_stores")).rows.filter(s=>normalize(s.name)==="caliskan group");
  if(stores.length!==1){await c.query("COMMIT");return {result:"store_not_unique",matches:stores.length};}
  const sid=stores[0].id;
  const parties=(await c.query("SELECT id,name FROM dukkan_parties WHERE store_id=$1 AND type IN ('customer','both')",[sid])).rows;
  const exact=parties.filter(p=>normalize(p.name)==="cuma akbulut");
  const alternatives=exact.length?exact:parties.filter(p=>normalize(p.name)==="cuma akabulut");
  const partyId=alternatives.length===1?Number(alternatives[0].id):null;
  const products=(await c.query("SELECT id,name,sku FROM dukkan_products WHERE store_id=$1 AND deleted_at IS NULL AND archived_at IS NULL",[sid])).rows;
  const lines=requestedRows.map(row=>{
   const candidates=products.filter(p=>row.sku?normalize(p.sku)===normalize(row.sku)&&(row.requiredWords||[]).every(w=>normalize(p.name).includes(w)):row.match?normalize(p.name)===normalize(row.match):false);
   return {productId:candidates.length===1?Number(candidates[0].id):null,sourceLabel:row.label,quantity:row.qty,unitPrice:row.price,taxRate:0};
  });
  const totals=draftTotals(lines);
  if(lines.length!==19||lines.reduce((n,l)=>n+l.quantity,0)!==176||totals.grandTotal!==137250)throw Error("Source screenshot totals did not match.");
  const saved=(await c.query("INSERT INTO dukkan_sales_drafts(id,store_id,party_id,party_hint,document_date,lines,subtotal,tax_total,grand_total,source_key) VALUES($1,$2,$3,$4,NULL,$5::jsonb,$6,$7,$8,$9) RETURNING id",[randomUUID(),sid,partyId,"Cuma Akbulut",JSON.stringify(lines),totals.subtotal,totals.taxTotal,totals.grandTotal,source])).rows[0];
  await c.query("COMMIT");
  return {result:"saved",id:saved.id,partyMatched:partyId!==null,matched:lines.filter(l=>l.productId!==null).length,unmatched:lines.filter(l=>l.productId===null).length,lines:lines.length,total:totals.grandTotal};
 }catch(error){await c.query("ROLLBACK");throw error;}finally{c.release();}
}

const requestedPurchaseRows:Array<[string,number,number,string]>=[["DINGILG RD-6005 SAÇ SAKAL TRAŞ MAKİNESİ",71,375,"RD-6005"],["DINGILG RD-609X SAÇ SAKAL TRAŞ MAKİNESİ",72,260,"RD-609X"],["DINGILG RD-6050 SAÇ SAKAL TRAŞ MAKİNESİ",63,350,"RD-6050"],["MR-128 TRAŞ MAKİNASI",68,365,"MR-128"],["DINGILG RD-6050X SAÇ SAKAL TRAŞ MAKİNESİ",4,450,"RD-6050X"],["MR. TRIMMER MRS-720 EPİLASYON CİHAZI",3,650,"MRS-720"],["MR. TRIMMER MR-6700 SAÇ SAKAL TRAŞ MAKİNESİ",19,650,"MR-6700"],["MR. TRIMMER MR-7700 SAÇ SAKAL TRAŞ MAKİNASI",4,650,"MR-7700"],["MR. TRIMMER MR-6600 SAÇ SAKAL TRAŞ MAKİNESİ",2,650,"MR-6600"],["MR. TRIMMER MR-7800 SAÇ SAKAL TRAŞ MAKİNESİ",4,650,"MR-7800"],["MR. TRIMMER MR-6800 SAÇ SAKAL TRAŞ MAKİNESİ",6,650,"MR-6800"],["MR. TRIMMER MR-4800 SAÇ SAKAL TRAŞ MAKİNESİ",3,650,"MR-4800"],["MR. TRIMMER MR-6900 ROYAL TRAŞ MAKİNASI",33,650,"MR-6900"],["MR. TRIMMER MR-7900 SAÇ SAKAL TRAŞ MAKİNESİ",3,650,"MR-7900"],["RAKS NORDA SAÇ KURUTMA",14,500,""],["Baharat öğütücü (el yazısı)",72,230,""]];

/** Owner-requested one-time catalog repair for the existing Aslan purchase draft.
 * Products and draft links commit together; no stock or ledger postings. */
async function completeAslanPurchaseProducts(c:PoolClient,prior:any){
 const batchKey="aslan-purchase-20261209-products-v1";
 const sid=Number(prior.store_id);
 if(prior.id!=="a465f127-329e-4cee-a865-9362ec99503d")throw Error("Aslan taslak kimliği doğrulanamadı.");
 const store=(await c.query("SELECT name FROM dukkan_stores WHERE id=$1",[sid])).rows[0];
 const party=(await c.query("SELECT name,type FROM dukkan_parties WHERE store_id=$1 AND id=$2",[sid,prior.party_id])).rows[0];
 if(normalize(store?.name)!=="caliskan group"||!["supplier","both"].includes(party?.type)||!(" "+normalize(party?.name)+" ").includes(" imam aslan "))throw Error("Aslan mağaza veya cari doğrulanamadı.");
 await c.query("CREATE TABLE IF NOT EXISTS dukkan_requested_product_batches(store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),batch_key TEXT NOT NULL,inserted_count INT NOT NULL,updated_count INT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(store_id,batch_key))");
 const done=(await c.query("SELECT inserted_count,updated_count FROM dukkan_requested_product_batches WHERE store_id=$1 AND batch_key=$2",[sid,batchKey])).rows[0];
 if(done)return {result:"products_already_completed",id:prior.id,inserted:Number(done.inserted_count),updated:Number(done.updated_count),status:prior.status,total:prior.grand_total,matched:prior.lines.filter((l:any)=>l.productId!==null).length};
 if(prior.status!=="draft"||prior.kind!=="purchase"||String(prior.date_text)!=="2026-12-09"||!Array.isArray(prior.lines)||prior.lines.length!==16||Number(prior.grand_total)!==167625)throw Error("Aslan taslağı değişmiş; ürün işlemi uygulanmadı.");
 if(!requestedPurchaseRows.every(([label,quantity,unitPrice],i)=>normalize(prior.lines[i].sourceLabel)===normalize(label)&&Number(prior.lines[i].quantity)===quantity&&Number(prior.lines[i].unitPrice)===unitPrice&&Number(prior.lines[i].taxRate)===0))throw Error("Aslan taslak satırları kaynak belgeyle uyuşmuyor.");
 const all=(await c.query("SELECT * FROM dukkan_products WHERE store_id=$1 ORDER BY id FOR UPDATE",[sid])).rows;
 const compact=(v:unknown)=>normalize(v).replace(/ /g,"");
 const occupied=new Set(all.flatMap(p=>[compact(p.sku),compact(p.b2b_source_sku)]).filter(Boolean));
 const active=(p:any)=>!p.deleted_at&&!p.archived_at;
 const models=(p:any,model:string)=>{
  const token=compact(model), name=normalize(p.name), words=name.split(" ");
  return [p.sku,p.b2b_source_sku].some(v=>compact(v)===token)||words.some((w:string,i:number)=>w===token||w+(words[i+1]||"")===token);
 };
 const matches=(p:any,label:string,model:string)=>{
  if(model)return models(p,model)||normalize(p.name)===normalize(label);
  if(label.startsWith("RAKS"))return /(^| )raks norda( |$)/.test(normalize(p.name))||compact(p.sku)==="raksnorda";
  return ["baharat ogutucu","baharat ogutucusu","baharat ogutme makinesi"].includes(normalize(p.name));
 };
 let inserted=0,updated=0;
 const used=new Set<string>(),linkedLines:any[]=[],report:any[]=[];
 for(let i=0;i<requestedPurchaseRows.length;i++){
  const [label,quantity,unitPrice,model]=requestedPurchaseRows[i], old=prior.lines[i];
  const candidates=all.filter(p=>matches(p,label,model));
  const live=candidates.filter(active);
  const selected=live.find(p=>String(p.id)===String(old.productId));
  const exact=live.filter(p=>normalize(p.name)===normalize(label));
  const skuExact=model?live.filter(p=>[p.sku,p.b2b_source_sku].some(v=>compact(v)===compact(model))):[];
  let product=selected||(live.length===1?live[0]:exact.length===1?exact[0]:skuExact.length===1?skuExact[0]:null);
  if(!product&&candidates.length)throw Error("Ürün eşleşmesi belirsiz veya arşivde: "+label+" / "+candidates.map(p=>p.id+":"+p.name).join("; "));
  if(old.productId!=null&&!product)throw Error("Mevcut taslak ürün bağlantısı doğrulanamadı: "+label);
  const salePrice=money(unitPrice*1.30);
  if(product){
   if(used.has(String(product.id)))throw Error("Aynı ürün iki fatura kalemine bağlanamaz: "+label);
   if(old.productId!=null&&String(old.productId)!==String(product.id))throw Error("Mevcut ürün bağlantısı değiştirilemez: "+label);
   const saved=await c.query("UPDATE dukkan_products SET purchase_price=$3,sale_price=$4,unit='ADET',category='TRAŞ MAKİNESİ',units_per_box=6,min_order_qty=1,campaign_price=CASE WHEN campaign_price>=$4 THEN NULL ELSE campaign_price END WHERE store_id=$1 AND id=$2 AND deleted_at IS NULL AND archived_at IS NULL RETURNING *",[sid,product.id,unitPrice,salePrice]);
   if(saved.rows.length!==1)throw Error("Ürün güncellenemedi: "+label);
   product=await syncDukkanToB2B(c,saved.rows[0]);updated++;
  }else{
   const brand=label.startsWith("DINGILG")?"DINGILG":label.startsWith("MR. TRIMMER")?"MR. TRIMMER":label.startsWith("RAKS")?"RAKS":null;
   const name=label==="Baharat öğütücü (el yazısı)"?"BAHARAT ÖĞÜTÜCÜ":label;
   const baseSku=model|| (label.startsWith("RAKS")?"RAKS-NORDA":"ASLAN-BAHARAT-OGUTUCU");
   let sku=baseSku, suffix=2;
   while(occupied.has(compact(sku)))sku=baseSku+"-"+suffix++;
   occupied.add(compact(sku));
   const saved=await c.query("INSERT INTO dukkan_products(store_id,name,sku,unit,purchase_price,sale_price,brand,category,units_per_box,min_order_qty,publish_b2b,images) VALUES($1,$2,$3,'ADET',$4,$5,$6,'TRAŞ MAKİNESİ',6,1,FALSE,'[]'::jsonb) RETURNING *",[sid,name,sku,unitPrice,salePrice,brand]);
   product=await syncDukkanToB2B(c,saved.rows[0]);inserted++;
  }
  used.add(String(product.id));
  linkedLines.push({...old,productId:Number(product.id)});
  report.push({id:String(product.id),sku:product.sku,model:model||label,price:salePrice});
 }
 const totals=draftTotals(linkedLines);
 if(used.size!==16||totals.grandTotal!==167625||linkedLines.reduce((n,l)=>n+Number(l.quantity),0)!==441)throw Error("Aslan toplam doğrulaması başarısız.");
 const verified=(await c.query("SELECT id,purchase_price,sale_price,unit,category,units_per_box,min_order_qty FROM dukkan_products WHERE store_id=$1 AND id=ANY($2::bigint[]) AND deleted_at IS NULL AND archived_at IS NULL",[sid,[...used]])).rows;
 if(verified.length!==16||!linkedLines.every(l=>{const p=verified.find(v=>String(v.id)===String(l.productId));return p&&Number(p.purchase_price)===Number(l.unitPrice)&&Number(p.sale_price)===money(Number(l.unitPrice)*1.30)&&p.unit==="ADET"&&p.category==="TRAŞ MAKİNESİ"&&Number(p.units_per_box)===6&&Number(p.min_order_qty)===1;}))throw Error("Aslan ürün kartı doğrulaması başarısız.");
 const changed=await c.query("UPDATE dukkan_sales_drafts SET lines=$2::jsonb,revision=revision+1,updated_at=NOW() WHERE id=$1 AND status='draft' AND revision=$3 RETURNING id",[prior.id,JSON.stringify(linkedLines),prior.revision]);
 if(changed.rows.length!==1)throw Error("Aslan taslağı eşzamanlı değişti.");
 await c.query("INSERT INTO dukkan_requested_product_batches(store_id,batch_key,inserted_count,updated_count) VALUES($1,$2,$3,$4)",[sid,batchKey,inserted,updated]);
 return {result:"products_completed",id:prior.id,inserted,updated,matched:16,unmatched:0,total:totals.grandTotal,report};
}

export async function seedRequestedPurchaseDraft(db:Pool){
 const c=await db.connect();const source="requested-purchase-20261209-aslan-167625";
 try{
  await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",[source]);
  const prior=(await c.query("SELECT *,document_date::text AS date_text FROM dukkan_sales_drafts WHERE source_key=$1 FOR UPDATE",[source])).rows[0];
  if(prior){const result=await completeAslanPurchaseProducts(c,prior);await c.query("COMMIT");return result;}
  const stores=(await c.query("SELECT id,name FROM dukkan_stores")).rows.filter(s=>normalize(s.name)==="caliskan group");
  if(stores.length!==1){await c.query("COMMIT");return {result:"store_not_unique",matches:stores.length};}
  const sid=stores[0].id;
  const parties=(await c.query("SELECT id,name FROM dukkan_parties WHERE store_id=$1 AND type IN ('supplier','both')",[sid])).rows.filter(p=>(" "+normalize(p.name)+" ").includes(" imam aslan "));
  if(parties.length!==1){await c.query("COMMIT");return {result:"supplier_not_unique",matches:parties.length};}
  const partyId=Number(parties[0].id);
  const products=(await c.query("SELECT id,name,sku FROM dukkan_products WHERE store_id=$1 AND deleted_at IS NULL AND archived_at IS NULL",[sid])).rows;
  const lines=requestedPurchaseRows.map(([label,quantity,unitPrice,model])=>{
   const token=normalize(model);
   const candidates=products.filter(p=>model?normalize(p.sku)===token||(" "+normalize(p.name)+" ").includes(" "+token+" "):label.startsWith("RAKS")?(" "+normalize(p.name)+" ").includes(" raks norda "):normalize(p.name)==="baharat ogutucu");
   return {productId:candidates.length===1?Number(candidates[0].id):null,sourceLabel:label,quantity,unitPrice,taxRate:0};
  });
  const t=draftTotals(lines);
  if(lines.length!==16||lines.reduce((n,l)=>n+l.quantity,0)!==441||t.grandTotal!==167625)throw Error("Alış belgesi toplamı uyuşmuyor.");
  const saved=(await c.query("INSERT INTO dukkan_sales_drafts(id,store_id,party_id,party_hint,document_date,kind,lines,subtotal,tax_total,grand_total,source_key) VALUES($1,$2,$3,$4,'2026-12-09','purchase',$5::jsonb,$6,$7,$8,$9) RETURNING id",[randomUUID(),sid,partyId,parties[0].name,JSON.stringify(lines),t.subtotal,t.taxTotal,t.grandTotal,source])).rows[0];
  await c.query("COMMIT");return {result:"saved",id:saved.id,party:parties[0].name,matched:lines.filter(l=>l.productId!==null).length,unmatched:lines.filter(l=>l.productId===null).length,lines:lines.length,total:t.grandTotal};
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
