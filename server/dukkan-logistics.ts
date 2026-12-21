import type {Express,Request,Response,RequestHandler} from "express";
import type {Pool,PoolClient} from "pg";
import {z} from "zod";
import {validFreightAreas,freightAreasText} from "../shared/freight-areas";
export const LOGISTICS_SCHEMA_SQL = [
 "CREATE TABLE IF NOT EXISTS dukkan_freight_companies(id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),name TEXT NOT NULL,contact TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL DEFAULT '',address TEXT NOT NULL DEFAULT '',cities TEXT NOT NULL DEFAULT '',tariff TEXT NOT NULL DEFAULT '',active BOOLEAN NOT NULL DEFAULT TRUE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
 "ALTER TABLE dukkan_freight_companies ADD COLUMN IF NOT EXISTS service_areas JSONB",
 "ALTER TABLE dukkan_freight_companies ADD COLUMN IF NOT EXISTS tax_number TEXT NOT NULL DEFAULT '' CHECK (tax_number = '' OR tax_number ~ '^[0-9]{10}$')",
 "ALTER TABLE dukkan_freight_companies ADD COLUMN IF NOT EXISTS tax_office TEXT NOT NULL DEFAULT '' CHECK (char_length(tax_office)<=500)",
 "ALTER TABLE dukkan_freight_companies ADD COLUMN IF NOT EXISTS legal_name TEXT NOT NULL DEFAULT '' CHECK (char_length(legal_name)<=500)",
 "CREATE UNIQUE INDEX IF NOT EXISTS dukkan_freight_company_name ON dukkan_freight_companies(store_id,lower(btrim(name)))",
 "ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS freight_company_id BIGINT",
 "ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS freight_snapshot JSONB",
 "ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS freight_company_id BIGINT",
 "ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS freight_snapshot JSONB"
].join(";\n");
export const freightIdSchema=z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional();
export const isFreight=(s:unknown)=>String(s??"").trim().toLocaleLowerCase("tr-TR")==="ambar";
export const freightTaxNumberSchema=z.string().trim().refine(v=>v===""||/^\d{10}$/.test(v),"VKN 10 haneli olmalıdır.");
export const freightCardSchema=z.object({taxNumber:freightTaxNumberSchema.optional(),taxOffice:z.string().trim().max(500).optional(),legalName:z.string().trim().max(500).optional(),name:z.string().trim().min(1).max(100),contact:z.string().trim().max(120).default(""),phone:z.string().trim().max(45).default(""),address:z.string().trim().max(1000).default(""),cities:z.string().trim().max(30000).default(""),serviceAreas:z.array(z.object({provinceId:z.number().int().positive(),districtIds:z.array(z.number().int().positive()).max(100)})).max(81).refine(validFreightAreas,"Geçersiz il veya ilçe seçimi.").optional(),tariff:z.string().trim().max(4000).default(""),active:z.boolean().default(true)});
const fail=(message:string,status=400):never=>{throw Object.assign(Error(message),{status});};
export async function resolveFreightSelection(c:PoolClient,sid:number,kind:string,shipping:unknown,id:number|null|undefined,previous?:any){
 if(kind!=="sale"||!isFreight(shipping)){
  if(id!=null)fail("Ambar firması yalnızca Ambar gönderim tipinde seçilebilir.");
  return {id:null,snapshot:null};
 }
 if(id===undefined&&previous){return {id:previous.freight_company_id??null,snapshot:previous.freight_snapshot??null};}
 if(id==null)return {id:null,snapshot:null};
 if(previous&&String(previous.freight_company_id)===String(id)&&previous.freight_snapshot)return {id,snapshot:previous.freight_snapshot};
 const row=(await c.query("SELECT id,name,contact,phone,address,cities,tariff,service_areas,tax_number,tax_office,legal_name FROM dukkan_freight_companies WHERE store_id=$1 AND id=$2 AND active=true FOR SHARE",[sid,id])).rows[0];
 if(!row)fail("Seçilen ambar firması bu mağazada aktif değil.",409);
 return {id,snapshot:{name:row.name,contact:row.contact,phone:row.phone,address:row.address,cities:row.cities,tariff:row.tariff,...(row.tax_number?{tax_number:row.tax_number}:{}),...(row.tax_office?{tax_office:row.tax_office}:{}),...(row.legal_name?{legal_name:row.legal_name}:{}),...(row.service_areas?{service_areas:row.service_areas}:{})}};
}
type Deps={ready:()=>Promise<Pool>;safe:(f:(req:Request,res:Response)=>Promise<unknown>)=>RequestHandler;store:(r:Request)=>number;manager:(r:Response)=>void};
export function registerDukkanLogistics(app:Express,d:Deps){
 const root="/api/dukkan/stores/:storeId/freight-companies";
 app.get(root,d.safe(async(req,res)=>{
  const db=await d.ready(),sid=d.store(req),manage=["owner","manager"].includes(String(res.locals.dukkanRole));
  const result=await db.query("SELECT id,name,contact,phone,address,cities,tariff,active,service_areas,tax_number,tax_office,legal_name FROM dukkan_freight_companies WHERE store_id=$1 AND (active OR $2::boolean) ORDER BY lower(name),id",[sid,manage&&req.query.all==="1"]);
  res.setHeader("Cache-Control","private,no-store");res.json(result.rows);
 }));
 app.post(root,d.safe(async(req,res)=>{
  d.manager(res);const p=freightCardSchema.parse(req.body),db=await d.ready();
  const r=await db.query("INSERT INTO dukkan_freight_companies(store_id,name,contact,phone,address,cities,tariff,active,service_areas,tax_number,tax_office,legal_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12) RETURNING *",[d.store(req),p.name,p.contact,p.phone,p.address,p.serviceAreas===undefined?p.cities:freightAreasText(p.serviceAreas),p.tariff,p.active,p.serviceAreas===undefined?null:JSON.stringify(p.serviceAreas),p.taxNumber??"",p.taxOffice??"",p.legalName??""]);res.status(201).json(r.rows[0]);
 }));
 app.patch(root+"/:companyId",d.safe(async(req,res)=>{
  d.manager(res);const p=freightCardSchema.parse(req.body),id=z.coerce.number().int().positive().parse(req.params.companyId),db=await d.ready();
  const r=await db.query("UPDATE dukkan_freight_companies SET name=$3,contact=$4,phone=$5,address=$6,cities=CASE WHEN $10::jsonb IS NULL AND service_areas IS NOT NULL THEN cities ELSE $7 END,tariff=$8,active=$9,service_areas=COALESCE($10::jsonb,service_areas),tax_number=COALESCE($11,tax_number),tax_office=CASE WHEN $11::text IS NOT NULL AND $11<>tax_number THEN COALESCE($12,'') ELSE COALESCE($12,tax_office) END,legal_name=CASE WHEN $11::text IS NOT NULL AND $11<>tax_number THEN COALESCE($13,'') ELSE COALESCE($13,legal_name) END,updated_at=NOW() WHERE store_id=$1 AND id=$2 RETURNING *",[d.store(req),id,p.name,p.contact,p.phone,p.address,p.serviceAreas===undefined?p.cities:freightAreasText(p.serviceAreas),p.tariff,p.active,p.serviceAreas===undefined?null:JSON.stringify(p.serviceAreas),p.taxNumber??null,p.taxOffice??null,p.legalName??null]);if(!r.rowCount)fail("Ambar firması bulunamadı.",404);res.json(r.rows[0]);
 }));
}
