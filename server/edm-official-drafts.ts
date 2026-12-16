import type {Express,RequestHandler} from "express";
import type {Pool} from "pg";
import {z} from "zod";
import {randomUUID} from "node:crypto";

const activeMode=()=>process.env.EDM_MODE==="production"?"production":"test";
export const draftSchema=z.object({
  mode:z.enum(["test","production"]),
  requestId:z.string().uuid(),
  recipient:z.object({name:z.string().trim().min(2).max(200),taxId:z.string().regex(/^(\d{10}|\d{11})$/),taxOffice:z.string().trim().max(100),city:z.string().trim().min(1).max(100),district:z.string().trim().min(1).max(100),address:z.string().trim().min(3).max(500)}),
  profile:z.enum(["TEMELFATURA","TICARIFATURA","EARSIVFATURA"]),
  lines:z.array(z.object({name:z.string().trim().min(1).max(200),quantity:z.number().int().min(1).max(100000),unitMinor:z.number().int().min(1).max(100000000),vat:z.union([z.literal(1),z.literal(10),z.literal(20)])})).min(1).max(100),
  note:z.string().trim().max(1000)
});
export function registerOfficialDraftRoutes(app:Express,admin:RequestHandler,pool:Pool|undefined){
  if(!pool){
    const unavailable:RequestHandler=(_req,res)=>{res.status(503).json({error:"Fatura taslakları için PostgreSQL bağlantısı gerekli."});};
    app.get("/api/admin/edm/drafts",admin,unavailable);
    app.post("/api/admin/edm/drafts",admin,unavailable);
    return;
  }
  let ready:Promise<unknown>|undefined;
  const ensure=()=>ready??=(pool.query(`CREATE TABLE IF NOT EXISTS edm_official_drafts (
    id UUID PRIMARY KEY, request_id UUID UNIQUE NOT NULL, payload JSONB NOT NULL,
    net_minor BIGINT NOT NULL, tax_minor BIGINT NOT NULL, total_minor BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).catch(e=>{ready=undefined;throw e;}));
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
