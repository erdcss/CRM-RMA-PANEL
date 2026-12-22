import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import {productImageAsset} from "./b2b-whatsapp-product-media";
import {staticMarketingTemplate} from "./b2b-automation-rules";
import {buildTemplateComponents,readTemplateForm,templateVariables} from "./b2b-template-editor";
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
  let detail=[e?.message,e?.error_user_msg].filter(x=>typeof x==="string").join(" — ").slice(0,800);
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

  startAlerts();
  app.get(base+"/application-alert",requireAdmin,async(_req,res)=>{
    try{
      await readyAlerts();
      const result=await pool!.query(`SELECT DISTINCT ON (a.is_test) a.is_test,coalesce(r.status,a.status) AS status,a.error_code,a.created_at
        FROM b2b_admin_wa_alerts a LEFT JOIN b2b_wa_inbox_receipts r ON r.sender_id=$1 AND r.wamid=a.wamid
        ORDER BY a.is_test,a.id DESC`,[senderId()]);
      return res.json({to:"0"+alertTo.slice(2),senderNameState,senderNumber,template:cfg()?templateState:"NO_CONFIG",recent:result.rows});
    }catch{return res.status(503).json({error:"Bildirim geçmişi alınamadı."});}
  });
  let lastTest=0;
  app.post(base+"/application-alert/test",requireAdmin,async(req,res)=>{
    if(!req.is("application/json")||req.body?.test!==true)return res.sendStatus(400);
    const c=cfg();
    if(!c)return res.status(409).json({error:"WhatsApp bağlantısı eksik."});
    if(Date.now()-lastTest<30000)return res.status(429).json({error:"İki test arasında 30 saniye bekleyin."});
    lastTest=Date.now();
    try{
      await readyAlerts();
      const status=await sendAlert(c,true);
      if(status==="name_required")return res.status(409).json({error:"Meta 131037 • Gönderen hattın görünen adı için onay gerekiyor. WhatsApp Manager → Telefon numaraları bölümünü kontrol edin."});
      if(status==="blocked")return res.status(409).json({error:"24 saatlik sohbet penceresi kapalı. Şablon onayını bekleyin veya kendi numaranızdan işletme hattına mesaj yazıp tekrar deneyin."});
      if(status!=="accepted")return res.status(502).json({error:status==="failed"?"Meta mesajı reddetti. Hata kodunu kontrol edin.":"Gönderim sonucu doğrulanamadı."});
      return res.json({ok:true});
    }catch{return res.status(503).json({error:"Test sonucu doğrulanamadı."});}
  });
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
      return res.json({templates:g.result.data.map((t:any)=>({id:String(t.id||""),name:String(t.name||""),status:String(t.status||""),category:String(t.category||""),language:String(t.language||""),sendable:staticMarketingTemplate(t),...editState(t)})),hasMore:!!g.result?.paging?.next});
    }catch{return res.status(502).json({error:"Şablonlar alınamadı"});}
  });
  // Creating or editing sends the text to Meta review; no customer message is sent here.
  app.post(base+"/templates",requireAdmin,async(req,res)=>{
    const c=cfg(),waba=(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID||"").trim();
    if(!c||!/^\d{5,25}$/.test(waba))return res.status(409).json({error:"WhatsApp işletme hesabı ayarı eksik"});
    if(!req.is("application/json"))return res.status(415).json({error:"JSON gerekli"});
    const name=String(req.body?.name||"").trim(),category=req.body?.category;
    if(!/^[a-z][a-z0-9_]{2,127}$/.test(name))return res.status(400).json({error:"Şablon adı küçük İngilizce harf, rakam ve alt çizgiden oluşmalı."});
    if(category!=="MARKETING"&&category!=="UTILITY")return res.status(400).json({error:"Kategori seçin."});
    const built=buildTemplateComponents(req.body?.form);
    if(!built.components)return res.status(400).json({error:built.error});
    try{
      const g=await graph(c,"/message_templates",{name,category,language:"tr",components:built.components},waba);
      if(!g.ok||!g.result?.id)return res.status(502).json({error:g.ok?"Meta kaydı doğrulamadı; listeyi yenileyin.":diagnostic(g)});
      return res.status(201).json({ok:true,status:String(g.result.status||"PENDING")});
    }catch{return res.status(502).json({error:"Meta yanıtı alınamadı. Tekrar göndermeden önce listeyi yenileyin."});}
  });
  app.post(base+"/templates/:id",requireAdmin,async(req,res)=>{
    const c=cfg(),waba=(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID||"").trim(),id=String(req.params.id);
    if(!c||!/^\d{5,25}$/.test(waba))return res.status(409).json({error:"WhatsApp işletme hesabı ayarı eksik"});
    if(!req.is("application/json"))return res.status(415).json({error:"JSON gerekli"});
    if(!/^\d{5,25}$/.test(id))return res.status(400).json({error:"Geçersiz şablon"});
    const built=buildTemplateComponents(req.body?.form);
    if(!built.components)return res.status(400).json({error:built.error});
    try{
      // The id must belong to our own account; never edit an arbitrary Graph object.
      const list=await graph(c,"/message_templates?fields=id,name,status,category,language,components&limit=100",undefined,waba);
      if(!list.ok)return res.status(502).json({error:diagnostic(list)});
      const current=(Array.isArray(list.result?.data)?list.result.data:[]).find((t:any)=>String(t.id)===id);
      if(!current)return res.status(404).json({error:"Şablon bulunamadı. Listeyi yenileyin."});
      const state=editState(current);
      if(!state.form)return res.status(409).json({error:state.editReason});
      const count=templateVariables(built.components.find(x=>x.type==="BODY").text)!.length;
      if(count!==state.form.examples.length&&await fixedVariables(current.name))return res.status(409).json({error:"Bu şablonu otomatik mesajlar kullanıyor; değişken sayısı "+state.form.examples.length+" olarak kalmalı."});
      const running=await pool!.query("SELECT 1 FROM b2b_wa_marketing_campaigns WHERE template_name=$1 AND language=$2 AND status='running' LIMIT 1",[current.name,current.language]);
      if(running.rowCount)return res.status(409).json({error:"Bu şablonla süren bir kampanya var. Kampanya bitince düzenleyin."});
      const g=await graph(c,"",{components:built.components},id);
      if(!g.ok||g.result?.success!==true)return res.status(502).json({error:g.ok?"Meta değişikliği doğrulamadı; listeyi yenileyin.":diagnostic(g)});
      return res.json({ok:true});
    }catch(e){console.error("WhatsApp template edit",e instanceof Error?e.message:"unknown");return res.status(502).json({error:"Sonuç doğrulanamadı. Tekrar göndermeden önce listeyi yenileyin."});}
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

      }
      const claim=await pool!.query(`INSERT INTO b2b_wa_inbox_messages(sender_id,contact_id,direction,kind,body,request_id,status,event_at,product_id)
        VALUES($1,$2,'out',$5,$3,$4,'sending',now(),$6) ON CONFLICT(sender_id,request_id) DO NOTHING RETURNING id`,[c.sender,contact,body,requestId,product?"product_card":"text",null]);
      if(!claim.rowCount)return res.status(409).json({error:"Bu gönderim zaten kaydedildi; mesaj geçmişini kontrol edin."});
      const id=claim.rows[0].id;
      try{
        const payload=product?{type:"interactive",interactive:{type:"cta_url",body:{text:body.slice(0,1024)},action:{name:"cta_url",parameters:{display_text:"Ürünü incele",url:product.url}}}}:{type:"text",text:{body,preview_url:false}};
        const g=await graph(c,"/messages",{messaging_product:"whatsapp",recipient_type:"individual",to:contact,...payload});
        const wamid=typeof g.result?.messages?.[0]?.id==="string"?g.result.messages[0].id:"";
        if(!g.ok||!wamid){
          const status=g.ok||g.code.startsWith("meta_http_5")?"unknown":"failed";
          await pool!.query("UPDATE b2b_wa_inbox_messages SET status=$2,error_code=$3 WHERE id=$1",[id,status,g.code]);
          return res.status(502).json({error:Number(g.result?.error?.code)===131037?"Meta 131037: Görünen işletme adı onayı gerekiyor. Mesaj Meta tarafından reddedildi.":g.code+"; geçmişi kontrol edin"});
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

// Only the CRM service owns the Meta credentials. Capture applications from
// both storefront and mobile in the same transaction as the user change.
function editState(t:any){
  if(t?.name===alertTemplate)return {form:null,editReason:"Başvuru bildirimi bu metne bağlı; panelden değiştirilemez"};
  const {form,reason}=readTemplateForm(t);
  return {form,editReason:reason||""};
}
async function fixedVariables(name:string){
  if(name===(process.env.WHATSAPP_APPROVAL_TEMPLATE_NAME||"").trim())return true;
  const r=await pool!.query("SELECT value FROM platform_settings WHERE key='b2b_whatsapp_marketing_welcome_template' LIMIT 1");
  return name===String(r.rows[0]?.value||process.env.WHATSAPP_MARKETING_WELCOME_TEMPLATE||"").trim();
}
const alertTo="905340432878";
const alertTemplate="caliskan_yeni_firma_basvurusu_v1";
const alertBody="Çalışkan B2B • Yeni üyelik başvurusu\nFirma: {{1}}\nTelefon: {{2}}\nBaşvuruyu yönetim panelinden inceleyebilirsiniz.";
let templateState="CHECKING", nextCheck=0, alertReady:Promise<void>|undefined;
async function initAlerts(){
  await ensureSchema();
  await automationState("application_alert");
  await pool!.query(`
    CREATE TABLE IF NOT EXISTS b2b_admin_wa_alerts(
      id BIGSERIAL PRIMARY KEY, applicant INTEGER, is_test BOOLEAN NOT NULL DEFAULT false,
      status TEXT NOT NULL DEFAULT 'waiting', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), wamid TEXT, error_code TEXT);
    CREATE INDEX IF NOT EXISTS b2b_admin_wa_wait ON b2b_admin_wa_alerts(id) WHERE status='waiting';
    CREATE OR REPLACE FUNCTION public.b2b_capture_application() RETURNS trigger LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP='UPDATE' AND OLD.application_status IS NOT DISTINCT FROM 'pending' THEN RETURN NEW; END IF;
      IF NOT EXISTS(SELECT 1 FROM public.b2b_automation_settings WHERE key='application_alert' AND NOT enabled) THEN
        INSERT INTO public.b2b_admin_wa_alerts(applicant) VALUES(NEW.id);
      END IF;
      RETURN NEW;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'B2B application alert enqueue failed %', SQLSTATE;
      RETURN NEW;
    END $fn$;
    DO $install$
    BEGIN
      IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.users'::regclass AND tgname='b2b_capture_application') THEN
        CREATE TRIGGER b2b_capture_application AFTER INSERT OR UPDATE OF application_status ON public.users
          FOR EACH ROW WHEN (NEW.role='b2b_customer' AND NEW.application_status='pending')
          EXECUTE FUNCTION public.b2b_capture_application();
      END IF;
    END $install$;
  `);
}
function readyAlerts(){
  return alertReady??=initAlerts().catch(e=>{alertReady=undefined;throw e;});
}
let senderNameState="CHECKING",senderNumber="",nextNameCheck=0;
async function checkSender(c:NonNullable<ReturnType<typeof cfg>>){
  if(Date.now()<nextNameCheck)return;
  nextNameCheck=Date.now()+120000;
  try{
    const g=await graph(c,"?fields=name_status,display_phone_number");
    senderNameState=g.ok?String(g.result?.name_status||"UNAVAILABLE"):"UNAVAILABLE";
    senderNumber=String(g.result?.display_phone_number||"");
  }catch{senderNameState="UNAVAILABLE";}
  console.info("[application-alert] sender-name",senderNameState);
}
async function checkTemplate(c:NonNullable<ReturnType<typeof cfg>>){
  if(Date.now()<nextCheck)return;
  nextCheck=Date.now()+60000;
  const account=process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim()||"";
  if(!/^\d{5,25}$/.test(account)){templateState="NO_ACCOUNT";return;}
  try{
    const list=await graph(c,"/message_templates?name="+alertTemplate+"&fields=name,status,language,components",undefined,account);
    if(!list.ok||!Array.isArray(list.result.data)){templateState=list.code;return;}
    const t=list.result.data.find((x:any)=>x.name===alertTemplate&&x.language==="tr");
    if(t){
      templateState=t.components?.find((x:any)=>x.type==="BODY")?.text===alertBody?String(t.status):"BODY_MISMATCH";
    }else if(await claimAutomation("application_template",account+":"+alertTemplate)){
      const created=await graph(c,"/message_templates",{name:alertTemplate,category:"UTILITY",language:"tr",
        components:[{type:"BODY",text:alertBody,example:{body_text:[["Örnek Firma","0500 000 00 00"]]}}]},account);
      templateState=created.ok?String(created.result.status||"PENDING"):created.code;
      await finishAutomation("application_template",account+":"+alertTemplate,templateState);
    }else if(!templateState.startsWith("meta_"))templateState="NOT_FOUND";
    if(templateState==="APPROVED")nextCheck=Date.now()+3600000;
  }catch{templateState="CHECK_FAILED";}
  finally{console.info("[application-alert] template",templateState);}
}
function alertPayload(company:string,phone:string,open:boolean){
  const clean=(v:string)=>String(v||"").replace(/[\s\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g," ").trim();
  const name=clean(company).slice(0,180)||"Firma adı belirtilmedi";
  const tel=clean(phone).replace(/[^+0-9 ()-]/g,"").slice(0,32)||"Telefon belirtilmedi";
  const base={messaging_product:"whatsapp",to:alertTo};
  return open?{...base,type:"text",text:{preview_url:false,body:alertBody.replace("{{2}}",()=>tel).replace("{{1}}",()=>name)}}:
    {...base,type:"template",template:{name:alertTemplate,language:{code:"tr"},components:[
      {type:"body",parameters:[{type:"text",text:name},{type:"text",text:tel}]}]}};
}
async function sendAlert(c:NonNullable<ReturnType<typeof cfg>>,test:boolean){
  const inbound=await pool!.query("SELECT max(event_at) AS last FROM b2b_wa_inbox_messages WHERE sender_id=$1 AND contact_id=$2 AND direction='in'",[c.sender,alertTo]);
  const open=isWaWindowOpen(inbound.rows[0]?.last);
  if(!open&&templateState!=="APPROVED")return "blocked";
  const row=test?(await pool!.query("INSERT INTO b2b_admin_wa_alerts(is_test,status) VALUES(true,'sending') RETURNING id")).rows[0]:
    (await pool!.query(`WITH next AS (SELECT id FROM b2b_admin_wa_alerts WHERE status='waiting' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE b2b_admin_wa_alerts a SET status='sending',updated_at=now() FROM next WHERE a.id=next.id RETURNING a.id,a.applicant`)).rows[0];
  if(!row)return "empty";
  let status="unknown",wamid=null,code=null;
  try{
    const user=test?{company_name:"TEST • Örnek Firma",phone:"0500 000 00 00"}:
      (await pool!.query("SELECT company_name,phone FROM users WHERE id=$1 AND role='b2b_customer' AND application_status<>'deleted'",[row.applicant])).rows[0];
    if(!user||(!test&&!await automationEnabled("application_alert")))status="skipped";
    else{
      const g=await graph(c,"/messages",alertPayload(user.company_name,user.phone,open));
      wamid=g.result?.messages?.[0]?.id||null;
      if(g.ok&&wamid)status="accepted";
      else if(!g.ok){status="failed";code=g.code;}
    }
  }catch{status="unknown";}
  await pool!.query("UPDATE b2b_admin_wa_alerts SET status=$2,wamid=$3,error_code=$4,updated_at=now() WHERE id=$1",[row.id,status,wamid,code]);
  console.info("[application-alert]",test?"test":"application",status,code||"");
  if(code==="meta_http_400_error_131037"){
    nextNameCheck=0;
    return "name_required";
  }
  return status;
}
let alertBusy=false,alertStarted=false;
function startAlerts(){
  if(alertStarted||!pool||!cfg())return;
  alertStarted=true;
  async function tick(){
    if(alertBusy)return;
    alertBusy=true;
    try{
      await readyAlerts();
      if(!await automationEnabled("application_alert"))return;
      const c=cfg()!;
      await Promise.all([checkTemplate(c),checkSender(c)]);
      // Only retry definite name rejections, never tests or uncertain deliveries.
      if(["APPROVED","AVAILABLE_WITHOUT_REVIEW","UNAVAILABLE","NONE"].includes(senderNameState)){
        await pool!.query(`UPDATE b2b_admin_wa_alerts SET status='waiting',updated_at=now()
          WHERE status='failed' AND NOT is_test AND wamid IS NULL AND error_code='meta_http_400_error_131037'
          AND created_at>now()-interval '24 hours' AND updated_at<now()-interval '15 minutes'`);
      }
      await pool!.query(`UPDATE b2b_admin_wa_alerts SET status=CASE WHEN status='sending' THEN 'unknown' ELSE 'expired' END
        WHERE (status='sending' AND updated_at<now()-interval '3 minutes') OR (status='waiting' AND created_at<now()-interval '24 hours')`);
      if(["DECLINED","PENDING_REVIEW","EXPIRED"].includes(senderNameState))return;
      const pending=await pool!.query("SELECT id FROM b2b_admin_wa_alerts WHERE status='waiting' LIMIT 5");
      for(const _ of pending.rows)if(await sendAlert(c,false)==="blocked")break;
    }catch(e:any){console.error("[application-alert] worker",e?.code||"error");}
    finally{alertBusy=false;}
  }
  void tick();
  setInterval(tick,10000).unref();
}
