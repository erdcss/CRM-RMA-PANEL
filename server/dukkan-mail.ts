import type { Express, Request, Response, RequestHandler } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { resolveInvoiceFormForStore } from "../shared/dukkan-invoice-forms";
import { renderDukkanInvoicePdf, type SalesInvoicePdfData } from "../client/src/lib/dukkan-invoice-pdf";
import type { jsPDF } from "jspdf";

type Kind="invoice"|"shipment";
export type DukkanMailMessage={to:string;subject:string;text:string;html:string;attachment?:{filename:string;content:string}};
export type DukkanMailService={provider:()=>string;send:(message:DukkanMailMessage)=>Promise<void>};
type Template={kind:Kind;subject:string;body:string};
const kinds=z.enum(["invoice","shipment"]);
const defaults:Record<Kind,Template>={
 invoice:{kind:"invoice",subject:"{{company}} | Satış faturanız · {{invoiceNo}}",body:"Sayın {{customer}},\n\n{{invoiceDate}} tarihli {{invoiceNo}} numaralı satış belgeniz hazırlanmıştır. Belgenizi bu e-postanın ekinde PDF olarak inceleyebilirsiniz.\n\nSiparişiniz için teşekkür eder, iş birliğimizin devamını dileriz.\n\nSaygılarımızla,\n{{company}}"},
 shipment:{kind:"shipment",subject:"{{company}} | Ürünleriniz sevk edildi · {{invoiceNo}}",body:"Sayın {{customer}},\n\n{{invoiceNo}} numaralı satış belgenize ait ürünleriniz sevk edilmiştir.\n\nGönderim şekli: {{shippingType}}\nKoli adedi: {{packageCount}}\n\nTeslimat sürecinde herhangi bir sorunuz olursa bizimle iletişime geçebilirsiniz. Bizi tercih ettiğiniz için teşekkür ederiz.\n\nSaygılarımızla,\n{{company}}"}
};
const fields=["company","customer","invoiceNo","invoiceDate","total","shippingType","packageCount","email","phone"];
const email=z.string().email().max(254);
export function parseDukkanEmails(value:unknown){
 const entries=String(value??"").split(/[;,\s]+/).map(x=>x.trim()).filter(Boolean);
 if(entries.length>10||entries.some(x=>!email.safeParse(x).success))throw Object.assign(Error("Cari e-posta adresleri geçersiz. En fazla 10 adresi virgül veya noktalı virgülle ayırın."),{status:400});
 return [...new Map(entries.map(e=>[e.toLowerCase(),e])).values()];
}
export const dukkanEmailField=z.string().trim().max(2600).refine(v=>{try{parseDukkanEmails(v);return true;}catch{return false;}},"Geçerli e-posta adreslerini virgülle ayırın.").transform(v=>parseDukkanEmails(v).join(", ")).optional();
const schema=z.object({subject:z.string().trim().min(1).max(240).refine(v=>!/[\r\n]/.test(v)),body:z.string().trim().min(1).max(6000)});
const fail=(message:string,status=400):never=>{throw Object.assign(Error(message),{status});};
const escape=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const fill=(v:string,values:Record<string,string>)=>v.replace(/\{\{([a-zA-Z]+)\}\}/g,(_,k)=>values[k]??"");
const money=(v:unknown)=>Number(v||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const date=(v:unknown)=>String(v??"").slice(0,10).split("-").reverse().join(".");
const fingerprint=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const SQL=[
 "CREATE TABLE IF NOT EXISTS dukkan_mail_templates(store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),kind TEXT NOT NULL CHECK(kind IN ('invoice','shipment')),subject TEXT NOT NULL,body TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_by INTEGER REFERENCES users(id),PRIMARY KEY(store_id,kind))",
 "CREATE TABLE IF NOT EXISTS dukkan_invoice_mail_log(id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),invoice_id BIGINT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('invoice','shipment')),recipient TEXT NOT NULL,request_key UUID NOT NULL,invoice_revision INTEGER NOT NULL,actor_id INTEGER NOT NULL REFERENCES users(id),status TEXT NOT NULL CHECK(status IN ('sending','sent','failed')),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),finished_at TIMESTAMPTZ,UNIQUE(store_id,request_key,recipient))",
 "CREATE INDEX IF NOT EXISTS dukkan_invoice_mail_lookup ON dukkan_invoice_mail_log(store_id,invoice_id,kind,created_at DESC)"
];
let fonts:Promise<string[]>|undefined;
export async function registerServerFonts(pdf:jsPDF){
 fonts??=Promise.all(["DejaVuSans.ttf","DejaVuSans-Bold.ttf"].map(async n=>{
   for(const base of ["dist/public/print-fonts","public/print-fonts"]){
    try{return (await readFile(resolve(process.cwd(),base,n))).toString("base64");}catch{}
   }
   throw Error("Fatura PDF yazı tipi bulunamadı.");
 })).catch(e=>{fonts=undefined;throw e;});
 const [normal,bold]=await fonts;
 pdf.addFileToVFS("DejaVuSans.ttf",normal);pdf.addFont("DejaVuSans.ttf","InvoiceUnicode","normal");
 pdf.addFileToVFS("DejaVuSans-Bold.ttf",bold);pdf.addFont("DejaVuSans-Bold.ttf","InvoiceUnicode","bold");
}
type Dependencies={ready:()=>Promise<Pool>;safe:(f:(req:Request,res:Response)=>Promise<unknown>)=>RequestHandler;store:(req:Request)=>number;user:(res:Response)=>number;accountant:(res:Response)=>void;manager:(res:Response)=>void;mail:DukkanMailService;balances:(db:Pool,sid:number,party:number,invoice:number,archive:null)=>Promise<Record<string,unknown>>};
export function registerDukkanMailRoutes(app:Express,d:Dependencies){
 let initialized:Promise<void>|undefined;
 const db=async()=>{const p=await d.ready();initialized??=(async()=>{for(const sql of SQL)await p.query(sql);})().catch(e=>{initialized=undefined;throw e;});await initialized;return p;};
 const root="/api/dukkan/stores/:storeId";
 async function templates(p:Pool,sid:number){
  const r=await p.query("SELECT kind,subject,body FROM dukkan_mail_templates WHERE store_id=$1",[sid]);
  return (["invoice","shipment"] as Kind[]).map(k=>({...defaults[k],...r.rows.find(x=>x.kind===k)} as Template));
 }
 async function prepare(p:Pool,sid:number,iid:number,kind:Kind){
  const r=await p.query("SELECT i.*,i.issued_at::text AS date_text,p.name AS party_name,p.email AS party_email,p.tax_number AS party_tax_number,p.phone AS party_phone,s.name AS store_name FROM dukkan_invoices i JOIN dukkan_parties p ON p.store_id=i.store_id AND p.id=i.party_id JOIN dukkan_stores s ON s.id=i.store_id WHERE i.store_id=$1 AND i.id=$2 AND i.kind='sale' AND i.status='posted' AND (i.b2b_order_id IS NULL OR $3::text='invoice')",[sid,iid,kind]);
  const doc=r.rows[0];if(!doc)fail(kind==="shipment"?"Sevk bildirimi için manuel satış faturası bulunamadı. B2B siparişlerinde Sevk Et işlemini kullanın.":"Satış faturası bulunamadı.",404);
  const rec=await p.query("SELECT settings FROM dukkan_invoice_form_templates WHERE store_id=$1 AND kind='sale'",[sid]);
  const form=resolveInvoiceFormForStore("sale",rec.rows[0]?.settings,doc.store_name);
  const recipients=parseDukkanEmails(doc.party_email);
  const template=(await templates(p,sid)).find(t=>t.kind===kind)!;
  const company=form.companyName||doc.store_name;
  const values={company,customer:doc.party_name,invoiceNo:String(doc.invoice_no),invoiceDate:date(doc.date_text),total:money(doc.grand_total),shippingType:doc.shipping_type||"Belirtilmedi",packageCount:doc.package_count==null?"Belirtilmedi":String(doc.package_count),email:form.companyEmail||"",phone:form.companyPhone||""};
  const subject=fill(template.subject,values).replace(/[\r\n]/g," ").slice(0,500),body=fill(template.body,values);
  const text=body+"\n\nBelge No: "+values.invoiceNo+"\nTarih: "+values.invoiceDate+"\n"+(kind==="invoice"?"Toplam: "+values.total+"\nEk: Satış belgesi (PDF). Dahili ön muhasebe belgesidir; GİB e-Fatura veya e-Arşiv yerine geçmez.\n":"")+(values.phone?"\nTelefon: "+values.phone:"")+(values.email?"\nE-posta: "+values.email:"");
  const heading=kind==="invoice"?"Satış belgeniz hazır":"Ürünleriniz sevk edildi";
  const html='<div style="background:#edf2f7;padding:24px 12px;font:15px/1.65 Arial,sans-serif;color:#142b4e"><div style="max-width:620px;margin:auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #dce5ef"><div style="background:#122a51;color:white;padding:25px;border-top:6px solid #ffd500"><div style="font-size:13px;font-weight:bold;color:#ffdc38;letter-spacing:1px">'+escape(company)+'</div><h1 style="font-size:24px;margin:6px 0">'+heading+'</h1></div><div style="padding:24px">'+body.split(/\n\s*\n/).map(b=>'<p style="margin:0 0 16px">'+escape(b).replace(/\n/g,"<br>")+'</p>').join("")+'<div style="background:#f3f7fc;border-radius:12px;padding:16px"><strong>Belge No:</strong> '+escape(values.invoiceNo)+'<br><strong>Tarih:</strong> '+escape(values.invoiceDate)+(kind==="invoice"?'<br><strong>Toplam:</strong> '+escape(values.total):"")+'</div>'+(kind==="invoice"?'<p style="font-size:12px;color:#64748b">PDF ektedir. Bu belge GİB e-Fatura veya e-Arşiv yerine geçmez.</p>':"")+'</div><div style="padding:16px 24px;border-top:1px solid #e3eaf3;font-size:12px;color:#64748b">'+escape(company)+' · '+escape([values.phone,values.email].filter(Boolean).join(" · "))+'</div></div></div>';
  const revision=Number(doc.revision||0);
  const token=fingerprint([sid,iid,kind,revision,recipients,subject,text,form]);
  const last=await p.query("SELECT recipient,status,created_at,finished_at FROM dukkan_invoice_mail_log WHERE store_id=$1 AND invoice_id=$2 AND kind=$3 ORDER BY id DESC LIMIT 20",[sid,iid,kind]);
  return {doc,form,recipients,subject,text,html,revision,token,history:last.rows};
 }
 app.get(root+"/mail/templates",d.safe(async(req,res)=>{
  d.manager(res);const p=await db();res.setHeader("Cache-Control","private,no-store");res.json({provider:d.mail.provider(),templates:await templates(p,d.store(req)),variables:fields});
 }));
 app.put(root+"/mail/templates/:kind",d.safe(async(req,res)=>{
  d.manager(res);const kind=kinds.parse(req.params.kind),v=schema.parse(req.body);
  const unknown=[...(v.subject+"\n"+v.body).matchAll(/\{\{([^{}]+)\}\}/g)].map(m=>m[1]).filter(x=>!fields.includes(x));
  if(unknown.length)fail("Bilinmeyen şablon değişkeni: "+unknown[0]);
  const p=await db();await p.query("INSERT INTO dukkan_mail_templates(store_id,kind,subject,body,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(store_id,kind) DO UPDATE SET subject=EXCLUDED.subject,body=EXCLUDED.body,updated_at=NOW(),updated_by=EXCLUDED.updated_by",[d.store(req),kind,v.subject,v.body,d.user(res)]);res.json({ok:true});
 }));
 app.delete(root+"/mail/templates/:kind",d.safe(async(req,res)=>{d.manager(res);const p=await db();await p.query("DELETE FROM dukkan_mail_templates WHERE store_id=$1 AND kind=$2",[d.store(req),kinds.parse(req.params.kind)]);res.json({ok:true});}));
 app.get(root+"/invoices/:invoiceId/mail/:kind",d.safe(async(req,res)=>{
  d.accountant(res);const p=await db(),kind=kinds.parse(req.params.kind),v=await prepare(p,d.store(req),z.coerce.number().int().positive().parse(req.params.invoiceId),kind);
  res.setHeader("Cache-Control","private,no-store");res.json({kind,provider:d.mail.provider(),recipients:v.recipients,subject:v.subject,text:v.text,token:v.token,history:v.history,invoiceNo:v.doc.invoice_no,customer:v.doc.party_name});
 }));
 app.post(root+"/invoices/:invoiceId/mail/:kind",d.safe(async(req,res)=>{
  d.accountant(res);const input=z.object({confirmed:z.literal(true),token:z.string().length(64),requestKey:z.string().uuid(),recipients:z.array(email).min(1).max(10)}).parse(req.body);
  const p=await db(),sid=d.store(req),iid=z.coerce.number().int().positive().parse(req.params.invoiceId),kind=kinds.parse(req.params.kind);
  const v=await prepare(p,sid,iid,kind);
  if(v.token!==input.token)fail("Fatura, alıcı veya şablon değişti. Önizlemeyi yeniden açın.",409);
  if(!v.recipients.length)fail("Cari kartına geçerli bir e-posta adresi ekleyin.");
  const selected=new Set(input.recipients);
  if(selected.size!==input.recipients.length||input.recipients.some(address=>!v.recipients.includes(address)))fail("Yalnızca cari kartında kayıtlı e-posta adreslerini seçin.");
  const recipients=v.recipients.filter(address=>selected.has(address));
  if(!["gmail_api","resend"].includes(d.mail.provider()))fail("PDF destekli e-posta servisi hazır değil. Ayarlar > Mail bölümünü kontrol edin.",503);
  let attachment:DukkanMailMessage["attachment"];
  if(kind==="invoice"){
   const lines=await p.query("SELECT l.id,l.product_id,l.quantity,l.unit_price,l.tax_rate,l.line_total,COALESCE(NULLIF(p.b2b_source_sku,''),p.sku) AS sku,p.name AS product_name,p.unit FROM dukkan_invoice_lines l JOIN dukkan_products p ON p.id=l.product_id AND p.store_id=$2 WHERE l.invoice_id=$1 ORDER BY l.id",[iid,sid]);
   const balance=await p.query("SELECT COALESCE(SUM(debit-credit),0) AS total FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=$2",[sid,v.doc.party_id]);
   const balances=await d.balances(p,sid,v.doc.party_id,iid,null);
   const detail={invoice:{...v.doc,issued_at:v.doc.date_text,party_balance:balance.rows[0]?.total??null,...balances},lines:lines.rows,template:v.form,officialInvoice:false,disclaimer:"Dahili ön muhasebe belgesidir; GİB e-Fatura veya e-Arşiv yerine geçmez."} as SalesInvoicePdfData;
   const pdf=await renderDukkanInvoicePdf(detail,{registerFonts:registerServerFonts,skipBrowserLogo:true});
   const content=Buffer.from(pdf.output("arraybuffer")).toString("base64");
   if(content.length>20_000_000)fail("Fatura PDF dosyası e-posta için çok büyük.");
   attachment={filename:"Caliskan-Satis-"+String(v.doc.invoice_no).replace(/[^a-zA-Z0-9_-]/g,"").slice(0,70)+".pdf",content};
  }
  // Recheck the approved preview immediately before claiming recipients.
  const current=await prepare(p,sid,iid,kind);if(current.token!==input.token)fail("Fatura veya alıcı değişti. Yeniden onaylayın.",409);
  const results=await Promise.all(recipients.map(async recipient=>{
   const claim=await p.query("INSERT INTO dukkan_invoice_mail_log(store_id,invoice_id,kind,recipient,request_key,invoice_revision,actor_id,status) VALUES($1,$2,$3,$4,$5,$6,$7,'sending') ON CONFLICT(store_id,request_key,recipient) DO NOTHING RETURNING id",[sid,iid,kind,recipient,input.requestKey,v.revision,d.user(res)]);
   if(!claim.rowCount){const old=await p.query("SELECT status FROM dukkan_invoice_mail_log WHERE store_id=$1 AND request_key=$2 AND recipient=$3 AND invoice_id=$4 AND kind=$5",[sid,input.requestKey,recipient,iid,kind]);return {recipient,status:old.rows[0]?.status||"failed"};}
   try{await d.mail.send({to:recipient,subject:v.subject,text:v.text,html:v.html,attachment});}
   catch{await p.query("UPDATE dukkan_invoice_mail_log SET status='failed',finished_at=NOW() WHERE id=$1",[claim.rows[0].id]);return {recipient,status:"failed"};}
   await p.query("UPDATE dukkan_invoice_mail_log SET status='sent',finished_at=NOW() WHERE id=$1",[claim.rows[0].id]);return {recipient,status:"sent"};
  }));
  res.json({results,allSent:results.every(x=>x.status==="sent")});
 }));
}
