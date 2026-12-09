import type {Express,RequestHandler} from "express";
import {pool} from "./db";
import {automationEnabled} from "./b2b-automation-center";

/**
 * Operational WhatsApp notifications are deliberately separate from
 * marketing/campaign consent. No opt-in -> no WhatsApp message.
 * An approved Meta Utility template must have TWO positional body variables:
 * {{1}} company name, {{2}} registered email address.
 */
export const APPROVAL_WA_NOTICE =
  "Çalışkan B2B firma başvurumun sonucu ve ilk giriş bilgilendirmesi için kayıtlı cep telefonuma WhatsApp üzerinden mesaj gönderilmesini kabul ediyorum. Bu izin isteğe bağlıdır ve pazarlama izninden ayrıdır.";
let schemaPromise:Promise<void>|null=null;
let workerStarted=false;
let processing=false;

export function approvalPhone(value:unknown):string|null {
  const digits=String(value||"").replace(/\D/g,"");
  const normalized=digits.length===10&&digits.startsWith("5")?"90"+digits
    :digits.length===11&&digits.startsWith("05")?"9"+digits:digits;
  return /^905\d{9}$/.test(normalized)?normalized:null;
}

function templateConfig(){
  const token=(process.env.WHATSAPP_ACCESS_TOKEN||"").trim();
  const numberId=(process.env.WHATSAPP_PHONE_NUMBER_ID||"").trim();
  const version=(process.env.WHATSAPP_GRAPH_VERSION||"v24.0").trim();
  const template=(process.env.WHATSAPP_APPROVAL_TEMPLATE_NAME||"").trim();
  const language=(process.env.WHATSAPP_APPROVAL_TEMPLATE_LANGUAGE||"tr").trim();
  if(!token||! /^\d{5,25}$/.test(numberId)||!/^v\d{1,2}\.\d$/.test(version)||
    !/^[a-z][a-z0-9_]{2,127}$/.test(template)||!/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language))
    return null;
  return {token,numberId,version,template,language};
}

export async function ensureApprovalWhatsAppSchema(){
  if(!pool)throw Error("Veritabanı bağlantısı yok");
  if(!schemaPromise) schemaPromise=pool.query([
    "CREATE TABLE IF NOT EXISTS b2b_wa_approval_consent(",
    "user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,",
    "opted_in BOOLEAN NOT NULL DEFAULT FALSE,source TEXT NOT NULL,notice TEXT NOT NULL,",
    "agreed_at TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());",
    "CREATE TABLE IF NOT EXISTS b2b_wa_approval_preference_events(id BIGSERIAL PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,opted_in BOOLEAN NOT NULL,source TEXT NOT NULL,notice TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());",
    "CREATE TABLE IF NOT EXISTS b2b_wa_approval_deliveries(",
    "id BIGSERIAL PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    "approved_at TIMESTAMPTZ NOT NULL,phone TEXT NOT NULL,",
    "status TEXT NOT NULL DEFAULT 'pending',wamid TEXT UNIQUE,error_code TEXT,",
    "queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),",
    "attempt_no INTEGER NOT NULL DEFAULT 1,",
    "UNIQUE(user_id,approved_at,attempt_no));",
    "ALTER TABLE b2b_wa_approval_deliveries ADD COLUMN IF NOT EXISTS attempt_no INTEGER NOT NULL DEFAULT 1;",
    "CREATE UNIQUE INDEX IF NOT EXISTS b2b_wa_approval_attempt_unique ON b2b_wa_approval_deliveries(user_id,approved_at,attempt_no);",
    "ALTER TABLE b2b_wa_approval_deliveries DROP CONSTRAINT IF EXISTS b2b_wa_approval_deliveries_user_id_approved_at_key;",
    "CREATE INDEX IF NOT EXISTS b2b_wa_approval_delivery_queue",
    "ON b2b_wa_approval_deliveries(status,queued_at);"
  ].join(" ")).then(()=>undefined).catch(error=>{schemaPromise=null;throw error});
  return schemaPromise;
}

export async function saveApprovalWhatsAppConsent(
  userId:number,optedIn:boolean,source:"web_signup"|"mobile_signup"
){
  await ensureApprovalWhatsAppSchema();
  await pool!.query([
    "INSERT INTO b2b_wa_approval_consent(user_id,opted_in,source,notice,agreed_at)",
    "VALUES($1,$2,$3,$4,CASE WHEN $2 THEN NOW() ELSE NULL END)",
    "ON CONFLICT(user_id) DO UPDATE SET opted_in=EXCLUDED.opted_in,",
    "source=EXCLUDED.source,notice=EXCLUDED.notice,",
    "agreed_at=EXCLUDED.agreed_at,updated_at=NOW()"
  ].join(" "),[userId,optedIn,source,APPROVAL_WA_NOTICE]);
}

export async function readApprovalWhatsAppPreference(userId:number){
  await ensureApprovalWhatsAppSchema();
  const result=await pool!.query("SELECT opted_in,updated_at FROM b2b_wa_approval_consent WHERE user_id=$1",[userId]);
  return {optedIn:result.rows[0]?.opted_in===true,updatedAt:result.rows[0]?.updated_at??null};
}
export async function updateApprovalWhatsAppPreference(userId:number,optedIn:boolean,source:"web_settings"|"mobile_settings"){
  await ensureApprovalWhatsAppSchema();
  const c=await pool!.connect();
  try{
    await c.query("BEGIN");
    const account=(await c.query("SELECT id,phone FROM users WHERE id=$1 AND role='b2b_customer' AND is_active=1 AND application_status='approved' FOR UPDATE",[userId])).rows[0];
    if(!account){await c.query("ROLLBACK");return null;}
    if(optedIn&&!approvalPhone(account.phone)){await c.query("ROLLBACK");return {invalidPhone:true} as const;}
    const current=(await c.query("SELECT opted_in,updated_at FROM b2b_wa_approval_consent WHERE user_id=$1 FOR UPDATE",[userId])).rows[0];
    let row=current;
    if(!current||current.opted_in!==optedIn){
      row=(await c.query("INSERT INTO b2b_wa_approval_consent(user_id,opted_in,source,notice,agreed_at) VALUES($1,$2,$3,$4,CASE WHEN $2 THEN NOW() ELSE NULL END) ON CONFLICT(user_id) DO UPDATE SET opted_in=EXCLUDED.opted_in,source=EXCLUDED.source,notice=EXCLUDED.notice,agreed_at=EXCLUDED.agreed_at,updated_at=NOW() RETURNING opted_in,updated_at",[userId,optedIn,source,APPROVAL_WA_NOTICE])).rows[0];
      await c.query("INSERT INTO b2b_wa_approval_preference_events(user_id,opted_in,source,notice) VALUES($1,$2,$3,$4)",[userId,optedIn,source,APPROVAL_WA_NOTICE]);
    }
    if(!optedIn)await c.query("UPDATE b2b_wa_approval_deliveries SET status='skipped',error_code='consent_revoked',updated_at=NOW() WHERE user_id=$1 AND status='pending'",[userId]);
    await c.query("COMMIT");
    return {optedIn:row.opted_in===true,updatedAt:row.updated_at};
  }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function queueApprovalWhatsApp(userId:number):Promise<boolean>{
  if(!pool)return false;
  await ensureApprovalWhatsAppSchema();
  const result=await pool.query([
    "INSERT INTO b2b_wa_approval_deliveries(user_id,approved_at,phone)",
    "SELECT u.id,u.approved_at,regexp_replace(u.phone,'[^0-9]','','g') FROM users u",
    "JOIN b2b_wa_approval_consent c ON c.user_id=u.id",
    "WHERE u.id=$1 AND u.role='b2b_customer' AND u.application_status='approved'",
    "AND u.is_active=1 AND u.approved_at IS NOT NULL AND u.credentials_sent_at IS NOT NULL",
    "AND c.opted_in=TRUE AND u.phone IS NOT NULL",
    "AND u.company_name NOT IN ('Çalışkan B2B - Apple İnceleme','Çalışkan B2B - Google Play İnceleme')",
    "ON CONFLICT(user_id,approved_at,attempt_no) DO NOTHING RETURNING id"
  ].join(" "),[userId]);
  if(result.rowCount)void processApprovalWhatsAppQueue()
    .catch(error=>console.error("Approval WhatsApp immediate worker",error));
  return Boolean(result.rowCount);
}

// Only explicit Graph 400 rejections without a message ID can be manually retried.
const retryableErrors=["meta_http_400_error_131037","meta_http_400_error_141010","meta_http_400_error_132001","meta_http_400_error_132000","meta_http_400_error_132012"];
// Manual resend preserves consent and every delivery's message ID.
export function approvalRetryBlock(item:any,now=Date.now()):string|null{
  if(item.opted_in!==true)return "Müşterinin WhatsApp onay bildirimi izni bulunmuyor.";
  if(item.application_status!=="approved"||Number(item.is_active)!==1)return "Firma hesabı aktif ve onaylı olmalıdır.";
  if(!item.approved_at||!item.credentials_sent_at||Number(item.must_change_password)!==1)return "İlk giriş tamamlanmış veya geçici şifre e-postası kayıtlı değil. İlk giriş şablonu tekrar gönderilemez.";
  if(!approvalPhone(item.phone)||!item.email||!item.company_name)return "Geçerli telefon, e-posta ve firma adı gerekli.";
  if(["Çalışkan B2B - Apple İnceleme","Çalışkan B2B - Google Play İnceleme"].includes(item.company_name))return "Mağaza inceleme hesabına bildirim gönderilmez.";
  if(Number(item.recent_attempts||0)>=3)return "Son 24 saat içinde en fazla üç gönderim denemesi yapılabilir.";
  if(!item.status)return null;
  if(["pending","sending","accepted","sent","unknown"].includes(item.status))return "Önce mevcut gönderimin kesin sonucunu bekleyin.";
  if(item.status==="failed"&&!(item.wamid&&item.error_code==="meta_delivery_failed")&&!(!item.wamid&&retryableErrors.includes(item.error_code)))return "Gönderim sonucu güvenli biçimde doğrulanamadı.";
  if(!["failed","expired","skipped","delivered","read"].includes(item.status))return "Bu durum yeniden gönderime uygun değil.";
  if(["delivered","read"].includes(item.status)&&now-new Date(item.queued_at).getTime()<300000)return "Teslim edilen bildirimi yeniden göndermek için 5 dakika geçmelidir.";
  return null;
}
let templateCache:{key:string;until:number;issue:string|null}|undefined;
function validApprovalTemplate(t:any){
  if(t?.status!=="APPROVED"||t?.category!=="UTILITY"||(t.parameter_format&&t.parameter_format!=="POSITIONAL")||!Array.isArray(t.components))return false;
  const bodies=t.components.filter((c:any)=>c.type==="BODY");
  if(bodies.length!==1||typeof bodies[0].text!=="string")return false;
  const vars=bodies[0].text.match(/\{\{[^{}]+\}\}/g)||[];
  if(vars.join(",")!=="{{1}},{{2}}")return false;
  return t.components.every((c:any)=>c.type==="BODY"||
    (c.type==="FOOTER"&&typeof c.text==="string"&&!c.text.includes("{{"))||
    (c.type==="HEADER"&&c.format==="TEXT"&&typeof c.text==="string"&&!c.text.includes("{{"))||
    (c.type==="BUTTONS"&&Array.isArray(c.buttons)&&c.buttons.every((b:any)=>
      (b.type==="URL"&&typeof b.url==="string"&&!b.url.includes("{{"))||b.type==="PHONE_NUMBER")));
}
async function approvalTemplateIssue(force=false):Promise<string|null>{
  const cfg=templateConfig(),waba=(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID||"").trim();
  if(!cfg||!/^\d{5,25}$/.test(waba))return "approval_template_config_missing";
  const key=[waba,cfg.template,cfg.language,cfg.version].join("|");
  if(!force&&templateCache?.key===key&&templateCache.until>Date.now())return templateCache.issue;
  let issue:string|null=null;
  try{
    const query=new URLSearchParams({name:cfg.template,fields:"name,status,category,language,parameter_format,components",limit:"100"});
    const res=await fetch("https://graph.facebook.com/"+cfg.version+"/"+waba+"/message_templates?"+query,{headers:{Authorization:"Bearer "+cfg.token},signal:AbortSignal.timeout(12000)});
    const data=await res.json().catch(()=>({})) as any;
    if(!res.ok||!Array.isArray(data.data))issue="approval_template_check_failed";
    else if(!data.data.some((t:any)=>t.name===cfg.template&&t.language===cfg.language&&validApprovalTemplate(t)))issue="approval_utility_template_not_approved_or_incompatible";
  }catch{issue="approval_template_check_failed";}
  templateCache={key,until:Date.now()+60000,issue};
  return issue;
}
async function sendApprovalTemplate(to:string,company:string,email:string){
  const cfg=templateConfig();
  if(!cfg)throw Error("whatsapp_not_configured");
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),13000);
  try{
    const result=await fetch("https://graph.facebook.com/"+cfg.version+"/"+cfg.numberId+"/messages",{
      method:"POST",signal:controller.signal,
      headers:{Authorization:"Bearer "+cfg.token,"Content-Type":"application/json"},
      body:JSON.stringify({
        messaging_product:"whatsapp",recipient_type:"individual",to,type:"template",
        template:{
          name:cfg.template,language:{code:cfg.language},
          components:[{type:"body",parameters:[
            {type:"text",text:company.slice(0,160)},
            {type:"text",text:email.slice(0,254)}
          ]}]
        }
      })
    });
    const body=await result.json().catch(()=>({})) as {
      messages?:Array<{id?:string}>;
      error?:{code?:number};
    };
    const wamid=String(body.messages?.[0]?.id||"").slice(0,255);
    if(!result.ok||!wamid)throw Error("meta_http_"+result.status+"_error_"+String(body.error?.code??"unknown"));
    return wamid;
  }finally{clearTimeout(timer);}
}

export async function processApprovalWhatsAppQueue(){
  if(!pool||processing||!templateConfig())return;
  processing=true;
  try{
    if(!await automationEnabled("approval_whatsapp"))return;
    await ensureApprovalWhatsAppSchema();
    // Never send a delayed "just approved" message days later after credentials are configured.
    await pool.query([
      "UPDATE b2b_wa_approval_deliveries SET status='expired',updated_at=NOW()",
      "WHERE status='pending' AND queued_at<NOW()-interval '24 hours'"
    ].join(" "));
    // Railway may restart while an HTTP response is unknown: no blind retries.
    await pool.query([
      "UPDATE b2b_wa_approval_deliveries SET status='unknown',error_code='send_outcome_unknown',updated_at=NOW()",
      "WHERE status='sending' AND updated_at<NOW()-interval '3 minutes'"
    ].join(" "));
    // Do not turn a missing/pending template into a permanent delivery failure.
    const waiting=await pool.query("SELECT 1 FROM b2b_wa_approval_deliveries WHERE status='pending' LIMIT 1");
    if(!waiting.rowCount)return;
    const issue=await approvalTemplateIssue();
    if(issue){
      await pool.query("UPDATE b2b_wa_approval_deliveries SET error_code=$1,updated_at=NOW() WHERE status='pending' AND error_code IS DISTINCT FROM $1",[issue]);
      return;
    }
    const claimed=await pool.query([
      "WITH claim AS (SELECT id FROM b2b_wa_approval_deliveries",
      "WHERE status='pending' ORDER BY queued_at LIMIT 10 FOR UPDATE SKIP LOCKED)",
      "UPDATE b2b_wa_approval_deliveries d SET status='sending',updated_at=NOW()",
      "FROM claim WHERE d.id=claim.id RETURNING d.id,d.user_id,d.approved_at,d.attempt_no"
    ].join(" "));
    for(const row of claimed.rows){
      try{
        if(!await automationEnabled("approval_whatsapp")){await pool.query("UPDATE b2b_wa_approval_deliveries SET status='pending',updated_at=now() WHERE id=$1",[row.id]);continue;}
        const result=await pool.query([
          "SELECT u.phone,u.company_name,u.email,u.application_status,u.is_active,",
          "u.approved_at,u.credentials_sent_at,u.must_change_password,c.opted_in",
          "FROM users u JOIN b2b_wa_approval_consent c ON c.user_id=u.id",
          "WHERE u.id=$1"
        ].join(" "),[row.user_id]);
        const user=result.rows[0];
        const to=approvalPhone(user?.phone);
        const eligible=user?.opted_in===true&&user?.application_status==="approved"
          &&Number(user?.is_active)===1&&user?.credentials_sent_at&&Number(user?.must_change_password)===1
          &&(Number(row.attempt_no)===1||Number(user?.must_change_password)===1)
          &&user?.approved_at&&new Date(user.approved_at).getTime()===new Date(row.approved_at).getTime()
          &&to&&user?.email&&user?.company_name;
        if(!eligible){
          await pool.query([
            "UPDATE b2b_wa_approval_deliveries SET status='skipped',",
            "error_code='consent_or_account_not_eligible',updated_at=NOW() WHERE id=$1"
          ].join(" "),[row.id]);
          continue;
        }
        const wamid=await sendApprovalTemplate(to,String(user.company_name),String(user.email));
        await pool.query([
          "UPDATE b2b_wa_approval_deliveries SET status='accepted',wamid=$2,",
          "error_code=NULL,phone=$3,updated_at=NOW() WHERE id=$1"
        ].join(" "),[row.id,wamid,to]);
      }catch(error){
        // A Meta API error is not necessarily a guarantee of non-delivery.
        // Admin can see the result; the system never re-sends automatically.
        const code=error instanceof Error?error.message:"unexpected";
        await pool.query([
          "UPDATE b2b_wa_approval_deliveries SET status='failed',error_code=$2,updated_at=NOW()",
          "WHERE id=$1"
        ].join(" "),[row.id,code.slice(0,120)]);
      }
    }
  }finally{processing=false;}
}

export function startApprovalWhatsAppWorker(){
  if(workerStarted||!pool)return;
  workerStarted=true;
  void ensureApprovalWhatsAppSchema().then(()=>processApprovalWhatsAppQueue())
    .catch(error=>console.error("Approval WhatsApp init",error));
  const timer=setInterval(()=>{
    void processApprovalWhatsAppQueue().catch(error=>console.error("Approval WhatsApp worker",error));
  },15000);
  timer.unref?.();
}

export async function applyApprovalWhatsAppWebhook(
  incoming:string|null,messageId:string|null,messageStatus:string|null
){
  if(!pool)return;
  await ensureApprovalWhatsAppSchema();
  if(incoming){
    const to=approvalPhone(incoming);
    if(to){
      await pool.query([
        "UPDATE b2b_wa_approval_consent c SET opted_in=FALSE,agreed_at=NULL,updated_at=NOW()",
        "FROM users u WHERE u.id=c.user_id",
        "AND regexp_replace(COALESCE(u.phone,''),'[^0-9]','','g')=$1"
      ].join(" "),[to]);
    }
  }
  if(messageId&&messageStatus&&["sent","delivered","read","failed"].includes(messageStatus)){
    const statuses=messageStatus==="read"?["accepted","sent","delivered","read"]:
      messageStatus==="delivered"?["accepted","sent","delivered"]:
      messageStatus==="sent"?["accepted","sent"]:["accepted","sent","failed"];
    await pool.query([
      "UPDATE b2b_wa_approval_deliveries SET status=$2,updated_at=NOW(),",
      "error_code=CASE WHEN $2='failed' THEN 'meta_delivery_failed' ELSE NULL END",
      "WHERE wamid=$1 AND status=ANY($3::text[])"
    ].join(" "),[messageId,messageStatus,statuses]);
  }
}

export function registerApprovalWhatsAppRoutes(app:Express,requireAdmin:RequestHandler){
  app.post("/api/admin/b2b-approval-whatsapp/:id/retry",requireAdmin,async(req,res)=>{
    res.setHeader("Cache-Control","private,no-store");
    const id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:"Geçersiz firma kimliği"});
    try{
      if(!await automationEnabled("approval_whatsapp"))return res.status(409).json({error:"Firma onay WhatsApp otomasyonu kapalı"});
      await ensureApprovalWhatsAppSchema();
      const issue=await approvalTemplateIssue(true);
      if(issue)return res.status(409).json({error:"Onaylı Utility şablonu doğrulanamadı: "+issue});
      const c=await pool!.connect();
      try{
        await c.query("BEGIN");
        const user=(await c.query("SELECT id,phone,email,company_name,application_status,is_active,approved_at,must_change_password,credentials_sent_at FROM users WHERE id=$1 AND role='b2b_customer' FOR UPDATE",[id])).rows[0];
        if(!user){await c.query("ROLLBACK");return res.status(404).json({error:"Firma bulunamadı"});}
        const consent=(await c.query("SELECT opted_in FROM b2b_wa_approval_consent WHERE user_id=$1 FOR UPDATE",[id])).rows[0];
        const latest=(await c.query("SELECT status,error_code,wamid,queued_at,attempt_no FROM b2b_wa_approval_deliveries WHERE user_id=$1 AND approved_at=$2 ORDER BY attempt_no DESC LIMIT 1 FOR UPDATE",[id,user.approved_at])).rows[0];
        const recent=(await c.query("SELECT COUNT(*) AS n FROM b2b_wa_approval_deliveries WHERE user_id=$1 AND queued_at>=NOW()-interval '24 hours'",[id])).rows[0];
        const reason=approvalRetryBlock({...user,...latest,opted_in:consent?.opted_in===true,recent_attempts:recent.n});
        if(reason){await c.query("ROLLBACK");return res.status(409).json({error:reason});}
        const inserted=await c.query("INSERT INTO b2b_wa_approval_deliveries(user_id,approved_at,phone,attempt_no) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,approved_at,attempt_no) DO NOTHING RETURNING id",[id,user.approved_at,approvalPhone(user.phone),Number(latest?.attempt_no||0)+1]);
        if(!inserted.rowCount){await c.query("ROLLBACK");return res.status(409).json({error:"Bildirim zaten kuyruğa alınmış. Durumu yenileyin."});}
        await c.query("COMMIT");
      }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
      void processApprovalWhatsAppQueue().catch(e=>console.error("Approval WhatsApp retry",e));
      return res.json({ok:true});
    }catch(error){console.error("Approval WhatsApp retry request",error);return res.status(503).json({error:"Bildirim tekrar kuyruğa alınamadı"});}
  });
  app.get("/api/admin/b2b-approval-whatsapp/:id",requireAdmin,async(req,res)=>{
    res.setHeader("Cache-Control","private,no-store");
    const id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:"Geçersiz firma kimliği"});
    try{
      await ensureApprovalWhatsAppSchema();
      const data=await pool!.query([
        "SELECT u.id,u.application_status,u.is_active,u.phone,u.email,u.company_name,",
        "COALESCE(c.opted_in,FALSE) AS opted_in,c.source AS consent_source,c.updated_at AS consent_updated_at,d.status,d.error_code,d.updated_at,d.wamid,d.queued_at,d.attempt_no,u.approved_at,u.must_change_password,u.credentials_sent_at,",
        "(SELECT COUNT(*) FROM b2b_wa_approval_deliveries r WHERE r.user_id=u.id AND r.queued_at>=NOW()-interval '24 hours') AS recent_attempts",
        "FROM users u LEFT JOIN b2b_wa_approval_consent c ON c.user_id=u.id",
        "LEFT JOIN LATERAL (SELECT status,error_code,updated_at,wamid,queued_at,attempt_no",
        "FROM b2b_wa_approval_deliveries WHERE user_id=u.id AND approved_at=u.approved_at",
        "ORDER BY attempt_no DESC LIMIT 1) d ON TRUE",
        "WHERE u.id=$1 AND u.role='b2b_customer'"
      ].join(" "),[id]);
      if(!data.rowCount)return res.status(404).json({error:"Firma bulunamadı"});
      const item=data.rows[0];
      const missing=["WHATSAPP_ACCESS_TOKEN","WHATSAPP_PHONE_NUMBER_ID","WHATSAPP_APPROVAL_TEMPLATE_NAME","WHATSAPP_BUSINESS_ACCOUNT_ID"]
        .filter(name=>!process.env[name]?.trim());
      return res.json({
        optedIn:item.opted_in===true,consentSource:item.consent_source??null,consentUpdatedAt:item.consent_updated_at??null,
        status:item.status||"not_queued",
        errorCode:item.error_code||null,
        updatedAt:item.updated_at||null,
        connected:Boolean(templateConfig()),
        templateName:templateConfig()?.template||null,templateLanguage:templateConfig()?.language||"tr",
        canRetry:!approvalRetryBlock(item)&&missing.length===0&&Boolean(templateConfig()),
        retryReason:approvalRetryBlock(item)||(missing.length||!templateConfig()?"WhatsApp Cloud API ayarları eksik.":null),
        attemptCount:Number(item.attempt_no||0),
        missing,
      });
    }catch(error){
      console.error("Approval WhatsApp status",error);
      return res.status(503).json({error:"WhatsApp gönderim bilgisi alınamadı"});
    }
  });
}
