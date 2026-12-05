import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import { normalizeWaId, waTimestamp, isWaWindowOpen, waBody } from "./b2b-whatsapp-inbox-helpers";

let schema: Promise<void> | null = null;
function cfg() {
  const token=(process.env.WHATSAPP_ACCESS_TOKEN||"").trim();
  const sender=(process.env.WHATSAPP_PHONE_NUMBER_ID||"").trim();
  const version=(process.env.WHATSAPP_GRAPH_VERSION||"v24.0").trim();
  return token && /^\d{5,25}$/.test(sender) && /^v\d{1,2}\.\d$/.test(version) ? {token,sender,version} : null;
}
function senderId(){return (process.env.WHATSAPP_PHONE_NUMBER_ID||"").trim();}
async function ensureSchema() {
  if(!pool)throw Error("PostgreSQL gerekli");
  if(!schema) schema=pool.query(`
    CREATE TABLE IF NOT EXISTS b2b_wa_inbox_messages(
      id BIGSERIAL PRIMARY KEY, sender_id TEXT NOT NULL, contact_id TEXT NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('in','out')), contact_name TEXT,
      kind TEXT NOT NULL, body TEXT NOT NULL, wamid TEXT, request_id TEXT,
      status TEXT NOT NULL, error_code TEXT,
      event_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE(sender_id,wamid), UNIQUE(sender_id,request_id)
    );
    CREATE INDEX IF NOT EXISTS b2b_wa_inbox_contact_time
      ON b2b_wa_inbox_messages(sender_id,contact_id,event_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS b2b_wa_inbox_receipts(
      sender_id TEXT NOT NULL, wamid TEXT NOT NULL, status TEXT NOT NULL,
      event_at TIMESTAMPTZ NOT NULL, PRIMARY KEY(sender_id,wamid)
    );
  `).then(()=>{}).catch(e=>{schema=null;throw e;});
  return schema;
}
// Called ONLY from the existing HMAC-verified webhook. Scope by configured phone ID.
export async function ingestWhatsAppInbox(value: any) {
  const sender=senderId();
  if(!sender || String(value?.metadata?.phone_number_id||"")!==sender)return;
  await ensureSchema();
  const contacts=Array.isArray(value.contacts)?value.contacts:[];
  for(const m of (Array.isArray(value.messages)?value.messages:[]).slice(0,100)){
    const contact=normalizeWaId(m?.from);
    const id=typeof m?.id==="string"?m.id:"";
    const at=waTimestamp(m?.timestamp);
    if(!contact||!id||id.length>255||!at)continue;
    const name=contacts.find((c:any)=>normalizeWaId(c?.wa_id)===contact)?.profile?.name;
    await pool!.query(`INSERT INTO b2b_wa_inbox_messages(sender_id,contact_id,direction,contact_name,kind,body,wamid,status,event_at)
      VALUES($1,$2,'in',$3,$4,$5,$6,'received',$7) ON CONFLICT(sender_id,wamid) DO NOTHING`,
      [sender,contact,typeof name==="string"?name.slice(0,160):null,String(m.type||"unknown").slice(0,40),waBody(m),id,at]);
  }
  for(const s of (Array.isArray(value.statuses)?value.statuses:[]).slice(0,100)){
    const id=typeof s?.id==="string"?s.id:"";
    const status=String(s?.status||"");
    const at=waTimestamp(s?.timestamp);
    if(!id||id.length>255||!at||!["sent","delivered","read","failed"].includes(status))continue;
    await pool!.query(`INSERT INTO b2b_wa_inbox_receipts(sender_id,wamid,status,event_at) VALUES($1,$2,$3,$4)
      ON CONFLICT(sender_id,wamid) DO UPDATE SET status=EXCLUDED.status,event_at=EXCLUDED.event_at
      WHERE CASE EXCLUDED.status WHEN 'read' THEN 4 WHEN 'delivered' THEN 3 WHEN 'failed' THEN 2 ELSE 1 END
        > CASE b2b_wa_inbox_receipts.status WHEN 'read' THEN 4 WHEN 'delivered' THEN 3 WHEN 'failed' THEN 2 ELSE 1 END`,
      [sender,id,status,at]);
  }
}
async function graph(c:NonNullable<ReturnType<typeof cfg>>,suffix:string,body?:unknown,objectId=c.sender){
  const response=await fetch("https://graph.facebook.com/"+c.version+"/"+objectId+suffix,{
    method:body?"POST":"GET",headers:{Authorization:"Bearer "+c.token,"Content-Type":"application/json"},
    signal:AbortSignal.timeout(15000),...(body?{body:JSON.stringify(body)}:{})
  });
  const result=await response.json().catch(()=>({})) as any;
  return {ok:response.ok,result,code:"meta_http_"+response.status+"_error_"+String(result?.error?.code??"unknown").slice(0,20)};
}
function diagnostic(g:Awaited<ReturnType<typeof graph>>):string{
  const e=g.result?.error;
  const code=Number(e?.code), sub=Number(e?.error_subcode);
  const label=g.code+(Number.isSafeInteger(sub)&&sub>0?" / alt kod "+sub:"");
  let detail=typeof e?.message==="string"?e.message.slice(0,800):"";
  for(const key of ["WHATSAPP_ACCESS_TOKEN","WHATSAPP_APP_SECRET","WHATSAPP_WEBHOOK_VERIFY_TOKEN"]){
    const secret=process.env[key]?.trim();
    if(secret)detail=detail.split(secret).join("[gizli]");
  }
  detail=detail.replace(/(?:access_token|appsecret_proof|client_secret)=[^\s&]+/gi,"[gizli]").replace(/\bBearer\s+\S+/gi,"[gizli]").replace(/\bEAA[A-Za-z0-9_-]{20,}\b/g,"[gizli]").slice(0,350);
  const hint=code===190?"Token geçersiz veya süresi dolmuş.":code===200||code===10||sub===33?"Sistem kullanıcısının WhatsApp hesabı varlık erişimini ve whatsapp_business_management iznini kontrol edin.":code===100?"Numara/hesap ID ve izinleri kontrol edin.":"";
  return [label,detail,hint].filter(Boolean).join(" — ");
}
export function registerWhatsAppInboxRoutes(app:Express,requireAdmin:RequestHandler){
  const base="/api/admin/b2b-whatsapp-inbox";
  app.use(base,(_req,res,next)=>{res.setHeader("Cache-Control","no-store");next();});
  app.get(base+"/connection",requireAdmin,(_req,res)=>{
    const missing=["WHATSAPP_ACCESS_TOKEN","WHATSAPP_PHONE_NUMBER_ID","WHATSAPP_APP_SECRET","WHATSAPP_WEBHOOK_VERIFY_TOKEN"].filter(k=>!process.env[k]?.trim());
    return res.json({configured:!!cfg()&&missing.length===0,missing,postgres:!!pool,phoneId:senderId(),version:process.env.WHATSAPP_GRAPH_VERSION||"v24.0",webhookPath:"/api/webhooks/whatsapp"});
  });
  app.post(base+"/check",requireAdmin,async(_req,res)=>{
    const c=cfg();if(!c)return res.status(409).json({error:"Meta erişim ayarları eksik"});
    try{
      const g=await graph(c,"?fields=id,display_phone_number,verified_name");
      if(g.ok&&String(g.result?.id)===c.sender)return res.json({ok:true,phone:String(g.result.display_phone_number||""),name:String(g.result.verified_name||""),method:"phone"});
      const waba=(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID||"").trim();
      if(/^\d{5,25}$/.test(waba)){
        const list=await graph(c,"/phone_numbers?fields=id,display_phone_number,verified_name&limit=100",undefined,waba);
        if(list.ok&&Array.isArray(list.result?.data)){
          const item=list.result.data.find((x:any)=>String(x?.id)===c.sender);
          if(item)return res.json({ok:true,phone:String(item.display_phone_number||""),name:String(item.verified_name||""),method:"waba"});
          const ids=list.result.data.map((x:any)=>String(x?.id||"")).filter((id:string)=>/^\d{5,25}$/.test(id)).join(", ");
          return res.status(409).json({error:"WhatsApp hesabı erişilebilir ancak yapılandırılan numara ilk numara listesinde bulunamadı. Görünen Phone Number ID: "+(ids||"yok")+". Meta WhatsApp Manager üzerinden kontrol edin. "+diagnostic(g)});
        }
        return res.status(502).json({error:"Numara sorgusu: "+diagnostic(g)+" | İşletme hesabı sorgusu: "+diagnostic(list)});
      }
      return res.status(502).json({error:diagnostic(g)+" | WHATSAPP_BUSINESS_ACCOUNT_ID eksik veya geçersiz."});
    }catch{return res.status(502).json({error:"Meta bağlantısı doğrulanamadı"});}
  });
  app.get(base+"/conversations",requireAdmin,async(_req,res)=>{
    try{
      await ensureSchema();
      const r=await pool!.query(`WITH recent AS (
        SELECT DISTINCT ON(contact_id) contact_id,body,direction,event_at FROM b2b_wa_inbox_messages
        WHERE sender_id=$1 ORDER BY contact_id,event_at DESC,id DESC
      ), info AS (
        SELECT contact_id,max(event_at) FILTER(WHERE direction='in') AS last_inbound,
          (array_agg(contact_name ORDER BY event_at DESC,id DESC) FILTER(WHERE contact_name IS NOT NULL))[1] AS name
        FROM b2b_wa_inbox_messages WHERE sender_id=$1 GROUP BY contact_id
      )
      SELECT recent.*,info.name,info.last_inbound FROM recent JOIN info USING(contact_id)
      ORDER BY recent.event_at DESC LIMIT 200`,[senderId()]);
      return res.json({conversations:r.rows.map(x=>({...x,canReply:isWaWindowOpen(x.last_inbound)}))});
    }catch{return res.status(503).json({error:"Gelen kutusu veritabanı kullanılamıyor"});}
  });
  app.get(base+"/messages",requireAdmin,async(req,res)=>{
    const contact=normalizeWaId(req.query.contact);
    if(!contact)return res.status(400).json({error:"Geçersiz kişi"});
    try{
      await ensureSchema();
      const r=await pool!.query(`SELECT m.id,m.direction,m.kind,m.body,m.event_at,
        COALESCE(s.status,m.status) AS status,m.error_code FROM b2b_wa_inbox_messages m
        LEFT JOIN b2b_wa_inbox_receipts s ON s.sender_id=m.sender_id AND s.wamid=m.wamid
        WHERE m.sender_id=$1 AND m.contact_id=$2 ORDER BY m.event_at DESC,m.id DESC LIMIT 200`,[senderId(),contact]);
      return res.json({messages:r.rows.reverse()});
    }catch{return res.status(503).json({error:"Mesajlar alınamadı"});}
  });
  app.post(base+"/reply",requireAdmin,async(req,res)=>{
    const c=cfg();
    if(!c||!process.env.WHATSAPP_APP_SECRET?.trim()||!process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim())return res.status(409).json({error:"Meta ve webhook ayarları eksik"});
    const contact=normalizeWaId(req.body?.contact);
    const body=typeof req.body?.text==="string"?req.body.text.trim():"";
    const requestId=typeof req.body?.requestId==="string"?req.body.requestId:"";
    if(!contact||!body||body.length>4096||!/^[-a-f0-9]{36}$/i.test(requestId))return res.status(400).json({error:"Geçersiz mesaj"});
    try{
      await ensureSchema();
      const r=await pool!.query("SELECT max(event_at) AS last_inbound FROM b2b_wa_inbox_messages WHERE sender_id=$1 AND contact_id=$2 AND direction='in'",[c.sender,contact]);
      if(!isWaWindowOpen(r.rows[0]?.last_inbound))return res.status(409).json({error:"24 saatlik müşteri hizmeti penceresi kapalı. Onaylı şablon kullanın."});
      const claim=await pool!.query(`INSERT INTO b2b_wa_inbox_messages(sender_id,contact_id,direction,kind,body,request_id,status,event_at)
        VALUES($1,$2,'out','text',$3,$4,'sending',now()) ON CONFLICT(sender_id,request_id) DO NOTHING RETURNING id`,[c.sender,contact,body,requestId]);
      if(!claim.rowCount)return res.status(409).json({error:"Bu gönderim zaten kaydedildi; mesaj geçmişini kontrol edin."});
      const id=claim.rows[0].id;
      try{
        const g=await graph(c,"/messages",{messaging_product:"whatsapp",recipient_type:"individual",to:contact,type:"text",text:{body,preview_url:false}});
        const wamid=typeof g.result?.messages?.[0]?.id==="string"?g.result.messages[0].id:"";
        if(!g.ok||!wamid){
          const status=g.ok||g.code.startsWith("meta_http_5")?"unknown":"failed";
          await pool!.query("UPDATE b2b_wa_inbox_messages SET status=$2,error_code=$3 WHERE id=$1",[id,status,g.code]);
          return res.status(502).json({error:g.code+"; geçmişi kontrol edin"});
        }
        await pool!.query("UPDATE b2b_wa_inbox_messages SET status='accepted',wamid=$2 WHERE id=$1",[id,wamid]);
        return res.json({ok:true,id});
      }catch{
        await pool!.query("UPDATE b2b_wa_inbox_messages SET status='unknown',error_code='send_outcome_unknown' WHERE id=$1",[id]).catch(()=>{});
        return res.status(502).json({error:"Gönderim sonucu belirsiz. Otomatik tekrar yapılmadı; geçmişi kontrol edin."});
      }
    }catch{return res.status(503).json({error:"Mesaj gönderimi tamamlanamadı; geçmişi kontrol edin."});}
  });
}
