import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import {productImageAsset,productImageHeader} from "./b2b-whatsapp-product-media";
import {staticMarketingTemplate} from "./b2b-automation-rules";
import {automationDefaults,automationEnabled,automationState,automationOverview,setAutomation,publicProducts,buildSalesDraft,localIntent,claimAutomation,finishAutomation,type AutomationKey} from "./b2b-automation-center";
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
    ALTER TABLE b2b_wa_inbox_messages ADD COLUMN IF NOT EXISTS product_id TEXT;
    CREATE INDEX IF NOT EXISTS b2b_wa_inbox_contact_time
      ON b2b_wa_inbox_messages(sender_id,contact_id,event_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS b2b_wa_contact_workspace(
      sender_id TEXT NOT NULL, contact_id TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'open',
      label TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY(sender_id,contact_id)
    );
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
      SELECT recent.*,info.name,info.last_inbound,COALESCE(w.stage,'open') AS stage,COALESCE(w.label,'') AS label,COALESCE(w.note,'') AS note FROM recent JOIN info USING(contact_id)
      LEFT JOIN b2b_wa_contact_workspace w ON w.sender_id=$1 AND w.contact_id=recent.contact_id
      ORDER BY recent.event_at DESC LIMIT 200`,[senderId()]);
      return res.json({conversations:r.rows.map(x=>({...x,canReply:isWaWindowOpen(x.last_inbound)}))});
    }catch{return res.status(503).json({error:"Gelen kutusu veritabanı kullanılamıyor"});}
  });
  app.post(base+"/contact",requireAdmin,async(req,res)=>{
    const contact=normalizeWaId(req.body?.contact),sender=senderId();
    const stage=req.body?.stage,label=req.body?.label,note=req.body?.note;
    if(!sender||!contact||!["open","waiting","resolved"].includes(stage)||typeof label!=="string"||label.length>60||typeof note!=="string"||note.length>2000)return res.status(400).json({error:"Geçersiz müşteri bilgisi"});
    try{
      await ensureSchema();
      const exists=await pool!.query("SELECT 1 FROM b2b_wa_inbox_messages WHERE sender_id=$1 AND contact_id=$2 LIMIT 1",[sender,contact]);
      if(!exists.rowCount)return res.status(404).json({error:"Görüşme bulunamadı"});
      await pool!.query(`INSERT INTO b2b_wa_contact_workspace(sender_id,contact_id,stage,label,note) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(sender_id,contact_id) DO UPDATE SET stage=EXCLUDED.stage,label=EXCLUDED.label,note=EXCLUDED.note,updated_at=now()`,[sender,contact,stage,label.trim(),note.trim()]);
      return res.json({ok:true});
    }catch{return res.status(503).json({error:"Müşteri bilgisi kaydedilemedi"});}
  });
  app.get(base+"/automations",requireAdmin,async(_req,res)=>{
    try{return res.json(await automationOverview());}catch{return res.status(503).json({error:"Otomasyon ayarları alınamadı"});}
  });
  app.post(base+"/automations",requireAdmin,async(req,res)=>{
    const key=req.body?.key,enabled=req.body?.enabled;
    if(typeof key!=="string"||!Object.prototype.hasOwnProperty.call(automationDefaults,key)||typeof enabled!=="boolean")return res.status(400).json({error:"Geçersiz otomasyon"});
    if(enabled&&["ai_auto","ai_draft"].includes(key)&&!process.env.OPENAI_API_KEY?.trim())return res.status(409).json({error:"OpenAI anahtarı tanımlı değil"});
    try{await setAutomation(key as AutomationKey,enabled);return res.json({ok:true});}catch{return res.status(503).json({error:"Ayar kaydedilemedi"});}
  });
  app.get(base+"/products",requireAdmin,async(req,res)=>{
    try{return res.json({products:await publicProducts(String(req.query.q||"").slice(0,120))});}catch{return res.status(503).json({error:"Ürünler alınamadı"});}
  });
  app.get(base+"/product-image/:id",requireAdmin,async(req,res)=>{
    const id=String(req.params.id||"");if(!id||id.length>80)return res.sendStatus(400);
    try{const asset=await productImageAsset(id);if(!asset)return res.sendStatus(404);
      if("link" in asset)return res.redirect(302,asset.link);
      res.setHeader("X-Content-Type-Options","nosniff");return res.type(asset.mime).send(asset.bytes);
    }catch{return res.sendStatus(404);}
  });
  app.post(base+"/ai-draft",requireAdmin,async(req,res)=>{
    const contact=normalizeWaId(req.body?.contact);if(!contact)return res.status(400).json({error:"Geçersiz görüşme"});
    try{
      if(!await automationEnabled("ai_draft"))return res.status(409).json({error:"Otomasyonlar sekmesinde AI taslağını etkinleştirin"});
      await ensureSchema();
      const last=await pool!.query("SELECT body FROM b2b_wa_inbox_messages WHERE sender_id=$1 AND contact_id=$2 AND direction='in' AND kind='text' ORDER BY event_at DESC,id DESC LIMIT 1",[senderId(),contact]);
      if(!last.rowCount)return res.status(404).json({error:"Müşteri mesajı bulunamadı"});
      return res.json(await buildSalesDraft(String(last.rows[0].body)));
    }catch{return res.status(502).json({error:"AI taslağı oluşturulamadı. OpenAI bağlantısını kontrol edin."});}
  });
  app.get(base+"/profile",requireAdmin,async(_req,res)=>{
    const c=cfg();if(!c)return res.status(409).json({error:"Meta ayarları eksik"});
    try{
      const g=await graph(c,"/whatsapp_business_profile?fields=about,address,description,email,websites,vertical,profile_picture_url");
      if(!g.ok)return res.status(502).json({error:diagnostic(g)});
      const item=g.result?.data?.[0];
      if(!item||typeof item!=="object")return res.status(502).json({error:"Meta profil verisi bulunamadı"});
      // Do not expose signed media URLs or tokens to browser.
      return res.json({profile:{about:item.about||"",address:item.address||"",description:item.description||"",email:item.email||"",websites:Array.isArray(item.websites)?item.websites:[],vertical:item.vertical||"OTHER",hasPhoto:!!item.profile_picture_url}});
    }catch{return res.status(502).json({error:"Profil alınamadı"});}
  });
  app.post(base+"/profile",requireAdmin,async(req,res)=>{
    const c=cfg();if(!c)return res.status(409).json({error:"Meta ayarları eksik"});
    if(!req.is("application/json"))return res.status(415).json({error:"JSON gerekli"});
    const body:any={messaging_product:"whatsapp"};
    const limits:Record<string,number>={about:139,address:256,description:512,email:128};
    for(const [key,max] of Object.entries(limits)){
      if(!(key in (req.body||{})))continue;
      const val=req.body[key];if(typeof val!=="string"||val.length>max)return res.status(400).json({error:key+" alanı geçersiz"});
      if(key==="email"&&val.trim()&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim()))return res.status(400).json({error:"E-posta geçersiz"});
      body[key]=val.trim();
    }
    if(req.body?.vertical!==undefined){
      if(!["OTHER","AUTO","BEAUTY","APPAREL","EDU","ENTERTAIN","EVENT_PLAN","FINANCE","GROCERY","GOVT","HOTEL","HEALTH","NONPROFIT","PROF_SERVICES","RETAIL","TRAVEL","RESTAURANT"].includes(req.body.vertical))return res.status(400).json({error:"Kategori geçersiz"});
      body.vertical=req.body.vertical;
    }
    if(req.body?.websites!==undefined){
      const sites=req.body.websites;
      if(!Array.isArray(sites)||sites.length>2||sites.some((v:any)=>typeof v!=="string"||v.length>256||!/^https?:\/\/[^\s]+$/i.test(v)))return res.status(400).json({error:"En fazla iki geçerli web adresi girin"});
      body.websites=sites;
    }
    if(Object.keys(body).length===1)return res.status(400).json({error:"Değişiklik bulunamadı"});
    try{const g=await graph(c,"/whatsapp_business_profile",body);if(!g.ok||g.result?.success!==true)return res.status(502).json({error:g.ok?"Meta değişikliği doğrulamadı":diagnostic(g)});return res.json({ok:true});}
    catch{return res.status(502).json({error:"Profil güncelleme sonucu doğrulanamadı; yeniden okuyun."});}
  });
  app.get(base+"/templates",requireAdmin,async(_req,res)=>{
    const c=cfg(),waba=(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID||"").trim();
    if(!c||!/^\d{5,25}$/.test(waba))return res.status(409).json({error:"WhatsApp işletme hesabı ayarı eksik"});
    try{
      const g=await graph(c,"/message_templates?fields=id,name,status,category,language,components&limit=100",undefined,waba);
      if(!g.ok)return res.status(502).json({error:diagnostic(g)});
      if(!Array.isArray(g.result?.data))return res.status(502).json({error:"Meta şablon listesi okunamadı"});
      return res.json({templates:g.result.data.map((t:any)=>({id:String(t.id||""),name:String(t.name||""),status:String(t.status||""),category:String(t.category||""),language:String(t.language||""),sendable:staticMarketingTemplate(t)})),hasMore:!!g.result?.paging?.next});
    }catch{return res.status(502).json({error:"Şablonlar alınamadı"});}
  });
  app.get(base+"/messages",requireAdmin,async(req,res)=>{
    const contact=normalizeWaId(req.query.contact);
    if(!contact)return res.status(400).json({error:"Geçersiz kişi"});
    try{
      await ensureSchema();
      const r=await pool!.query(`SELECT m.id,m.direction,m.kind,m.body,m.event_at,m.product_id,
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
    let body=typeof req.body?.text==="string"?req.body.text.trim():"";
    const productId=typeof req.body?.productId==="string"?req.body.productId:"";
    let product:Awaited<ReturnType<typeof publicProducts>>[number]|undefined;
    let header:Awaited<ReturnType<typeof productImageHeader>>|undefined;
    const requestId=typeof req.body?.requestId==="string"?req.body.requestId:"";
    if(!contact||(!body&&!productId)||body.length>4096||productId.length>80||!/^[-a-f0-9]{36}$/i.test(requestId))return res.status(400).json({error:"Geçersiz mesaj"});
    try{
      await ensureSchema();
      const r=await pool!.query("SELECT max(event_at) AS last_inbound FROM b2b_wa_inbox_messages WHERE sender_id=$1 AND contact_id=$2 AND direction='in'",[c.sender,contact]);
      if(!isWaWindowOpen(r.rows[0]?.last_inbound))return res.status(409).json({error:"24 saatlik müşteri hizmeti penceresi kapalı. Onaylı şablon kullanın."});
      if(productId){
        product=(await publicProducts("",productId))[0];
        if(!product)return res.status(404).json({error:"Aktif, herkese açık ürün bulunamadı"});
        body=product.name+"\n"+(product.stock>0?"Stokta görünüyor":"Stokta görünmüyor")+"\nGüncel fiyat için bayi girişi yapınız.\n"+product.url;
        const asset=await productImageAsset(product.id);
        if(!asset)return res.status(422).json({error:"Ürünün kullanılabilir görseli bulunamadı. Görsel ekleyip tekrar deneyin."});
        try{header=await productImageHeader(asset,c);}catch{return res.status(502).json({error:"Ürün görseli Meta’ya yüklenemedi. Mesaj gönderilmedi."});}
        if(!isWaWindowOpen(r.rows[0]?.last_inbound))return res.status(409).json({error:"24 saatlik yanıt penceresi kapandı. Mesaj gönderilmedi."});
      }
      const claim=await pool!.query(`INSERT INTO b2b_wa_inbox_messages(sender_id,contact_id,direction,kind,body,request_id,status,event_at,product_id)
        VALUES($1,$2,'out',$5,$3,$4,'sending',now(),$6) ON CONFLICT(sender_id,request_id) DO NOTHING RETURNING id`,[c.sender,contact,body,requestId,product?"product_card":"text",product?.id||null]);
      if(!claim.rowCount)return res.status(409).json({error:"Bu gönderim zaten kaydedildi; mesaj geçmişini kontrol edin."});
      const id=claim.rows[0].id;
      try{
        const payload=product?{type:"interactive",interactive:{type:"cta_url",header,body:{text:body.slice(0,1024)},action:{name:"cta_url",parameters:{display_text:"Ürünü incele",url:product.url}}}}:{type:"text",text:{body,preview_url:false}};
        const g=await graph(c,"/messages",{messaging_product:"whatsapp",recipient_type:"individual",to:contact,...payload});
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

let autoStarted=false,autoBusy=false;
export function startWhatsAppSalesWorker(){
  if(autoStarted||!pool)return;autoStarted=true;
  const tick=async()=>{
    const c=cfg();if(autoBusy||!c||!process.env.WHATSAPP_APP_SECRET?.trim())return;
    autoBusy=true;
    try{
      const [ai,welcome]=await Promise.all([automationState("ai_auto"),automationState("wa_welcome")]);
      if(!ai.enabled&&!welcome.enabled)return;
      await ensureSchema();
      const rows=await pool!.query(`SELECT DISTINCT ON (m.contact_id) m.id,m.contact_id,m.body,m.event_at,
        NOT EXISTS(SELECT 1 FROM b2b_wa_inbox_messages old WHERE old.sender_id=m.sender_id AND old.contact_id=m.contact_id AND old.direction='in' AND old.id<m.id) AS first_message
        FROM b2b_wa_inbox_messages m
        WHERE m.sender_id=$1 AND m.direction='in' AND m.kind='text' AND m.event_at>now()-interval '10 minutes'
        AND NOT EXISTS(SELECT 1 FROM b2b_wa_inbox_messages newer WHERE newer.sender_id=m.sender_id AND newer.contact_id=m.contact_id AND (newer.event_at>m.event_at OR(newer.event_at=m.event_at AND newer.id>m.id)))
        AND NOT EXISTS(SELECT 1 FROM b2b_automation_runs ar WHERE ar.key IN ('wa_dispatch','ai_auto','wa_welcome') AND ar.ref=m.sender_id||':'||m.id::text)
        AND NOT EXISTS(SELECT 1 FROM b2b_wa_contact_workspace w WHERE w.sender_id=m.sender_id AND w.contact_id=m.contact_id AND w.stage='waiting')
        AND NOT EXISTS(SELECT 1 FROM b2b_wa_inbox_messages prev WHERE prev.sender_id=m.sender_id AND prev.contact_id=m.contact_id AND prev.request_id LIKE 'auto:%' AND prev.event_at>now()-interval '1 minute')
        ORDER BY m.contact_id,m.event_at DESC,m.id DESC LIMIT 10`,[c.sender]);
      for(const row of rows.rows){
        const intent=localIntent(row.body);
        const useWelcome=welcome.enabled&&welcome.since&&row.first_message&&intent==="hello"&&new Date(row.event_at)>=new Date(welcome.since);
        const useAI=ai.enabled&&ai.since&&new Date(row.event_at)>=new Date(ai.since);
        if(intent==="stop"||(!useWelcome&&!useAI))continue;
        const key=useWelcome?"wa_welcome":"ai_auto",ref=c.sender+":"+row.id;
        // Shared claim across modes/replicas; no repeat on ambiguous delivery.
        if(!await automationEnabled(key)||!await claimAutomation("wa_dispatch",ref))continue;
        if(!await claimAutomation(key,ref))continue;
        let msgId:string|undefined;
        try{
          const answer=useWelcome?{text:"Merhaba, Çalışkan B2B'ye hoş geldiniz. Ben otomatik satış asistanıyım. Ürün adını veya kodunu paylaşabilirsiniz. Yetkiliyle görüşmek için TEMSİLCİ yazın.",handoff:false}:await buildSalesDraft(row.body,true);
          if(answer.handoff){
            await pool!.query(`INSERT INTO b2b_wa_contact_workspace(sender_id,contact_id,stage) VALUES($1,$2,'waiting') ON CONFLICT(sender_id,contact_id) DO UPDATE SET stage='waiting',updated_at=now()`,[c.sender,row.contact_id]);
            await finishAutomation(key,ref,"handoff");continue;
          }
          // Recheck manual response, newer inbound, switch, and current service window immediately before sending.
          const current=await pool!.query("SELECT m.id,m.event_at,m.direction,COALESCE(w.stage,'open') AS stage FROM b2b_wa_inbox_messages m LEFT JOIN b2b_wa_contact_workspace w ON w.sender_id=m.sender_id AND w.contact_id=m.contact_id WHERE m.sender_id=$1 AND m.contact_id=$2 ORDER BY m.event_at DESC,m.id DESC LIMIT 1",[c.sender,row.contact_id]);
          if(!answer.text||!await automationEnabled(key)||current.rows[0]?.stage==="waiting"||String(current.rows[0]?.id)!==String(row.id)||!isWaWindowOpen(current.rows[0]?.event_at)){await finishAutomation(key,ref,"skipped");continue;}
          const claim=await pool!.query(`INSERT INTO b2b_wa_inbox_messages(sender_id,contact_id,direction,kind,body,request_id,status,event_at) VALUES($1,$2,'out','text',$3,$4,'sending',now()) ON CONFLICT(sender_id,request_id) DO NOTHING RETURNING id`,[c.sender,row.contact_id,answer.text,"auto:"+ref]);
          msgId=claim.rows[0]?.id;if(!msgId){await finishAutomation(key,ref,"skipped");continue;}
          const g=await graph(c,"/messages",{messaging_product:"whatsapp",to:row.contact_id,type:"text",text:{body:answer.text,preview_url:false}});
          const wamid=g.result?.messages?.[0]?.id;
          if(!g.ok||typeof wamid!=="string"){await pool!.query("UPDATE b2b_wa_inbox_messages SET status='unknown',error_code=$2 WHERE id=$1",[msgId,g.code]);await finishAutomation(key,ref,"unknown");continue;}
          await pool!.query("UPDATE b2b_wa_inbox_messages SET status='accepted',wamid=$2 WHERE id=$1",[msgId,wamid]);await finishAutomation(key,ref,"accepted");
        }catch{if(msgId)await pool!.query("UPDATE b2b_wa_inbox_messages SET status='unknown' WHERE id=$1",[msgId]).catch(()=>{});await finishAutomation(key,ref,"unknown").catch(()=>{});}
      }
    }catch{console.error("WhatsApp sales automation worker failed");}finally{autoBusy=false;}
  };
  void tick();setInterval(()=>void tick(),15000).unref?.();
}
