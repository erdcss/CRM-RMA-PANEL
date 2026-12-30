import type {Express,RequestHandler} from "express";
import {pool} from "./db";
import {automationEnabled,claimAutomation,finishAutomation} from "./b2b-automation-center";
import {ensureB2BCartTracking} from "./b2b-abandoned-carts";
import {ensureMarketingSchema,marketingConfig,metaHealth,sendTemplate} from "./b2b-whatsapp-marketing";
import {describeDeliveryError} from "./b2b-whatsapp-errors";
import {CART_WA_BODY,CART_WA_TEMPLATE,cartReminderComponents,cartTemplateRequest,cartTemplateState,withinSendingHours} from "./b2b-cart-whatsapp-rules";

// One WhatsApp reminder per cart cycle and at most one a week per customer.
// Only recent carts qualify, so switching this on never messages long-forgotten carts.
export const ELIGIBLE_CARTS=`
  FROM b2b_customer_carts c JOIN users u ON u.id=c.user_id
  JOIN b2b_wa_marketing_consent m ON m.user_id=c.user_id AND m.opted_in=TRUE
  WHERE c.last_activity_at<=now()-interval '4 hours' AND c.last_activity_at>now()-interval '72 hours'
  AND jsonb_array_length(c.web_items)+jsonb_array_length(c.mobile_items)+jsonb_array_length(c.marketplace_items)>0
  AND COALESCE(c.reminder_status,'')<>'order_placed'
  AND u.role='b2b_customer' AND u.is_active=1 AND u.application_status='approved'
  AND COALESCE(u.company_name,'') NOT IN ('Çalışkan B2B - Apple İnceleme','Çalışkan B2B - Google Play İnceleme')
  AND regexp_replace(COALESCE(u.phone,''),'[^0-9]','','g') ~ '^905[0-9]{9}$'
  AND NOT EXISTS(SELECT 1 FROM b2b_orders o WHERE o.user_id=c.user_id AND o.created_at>=c.last_activity_at
    AND LOWER(COALESCE(o.status,'')) IN ('paid','paid_stock_review','completed','awaiting_bank_transfer','awaiting_bank_confirmation','approved','confirmed','onaylandi'))
  AND NOT (jsonb_array_length(c.marketplace_items)>0 AND EXISTS(SELECT 1 FROM mp_order_drafts x
    WHERE x.buyer_user_id=c.user_id AND x.created_at>=c.last_activity_at AND x.status='pending_confirmation'))
  AND NOT EXISTS(SELECT 1 FROM b2b_wa_marketing_deliveries d WHERE d.kind='cart_reminder' AND d.user_id=c.user_id
    AND (d.ref=c.cycle_id::text OR (d.status<>'failed' AND d.queued_at>now()-interval '7 days')))`;
// Conditions are checked again inside the claim, so an order or opt-out just before sending wins.
export const CLAIM_CART=`INSERT INTO b2b_wa_marketing_deliveries(user_id,kind,phone,status,ref)
  SELECT c.user_id,'cart_reminder',regexp_replace(u.phone,'[^0-9]','','g'),'sending',c.cycle_id::text ${ELIGIBLE_CARTS} AND c.user_id=$1
  ON CONFLICT DO NOTHING RETURNING id,phone,
    (SELECT company_name FROM users WHERE id=$1) AS company_name,
    (SELECT jsonb_array_length(web_items)+jsonb_array_length(mobile_items)+jsonb_array_length(marketplace_items) FROM b2b_customer_carts WHERE user_id=$1) AS items`;

let templateState="CHECKING",nextTemplateCheck=0,blockedUntil=0,started=false,busy=false;
async function ready(){await ensureMarketingSchema();await ensureB2BCartTracking();}

async function checkTemplate(cfg:NonNullable<ReturnType<typeof marketingConfig>>,create:boolean){
  if(Date.now()<nextTemplateCheck)return;
  nextTemplateCheck=Date.now()+60000;
  const account=(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID||"").trim();
  if(!/^\d{5,25}$/.test(account)){templateState="NO_ACCOUNT";return;}
  const url="https://graph.facebook.com/"+cfg.version+"/"+account+"/message_templates";
  const headers={Authorization:"Bearer "+cfg.token,"Content-Type":"application/json"};
  try{
    const response=await fetch(url+"?name="+CART_WA_TEMPLATE+"&fields=name,status,language,components",{headers,signal:AbortSignal.timeout(12000)});
    const list=await response.json().catch(()=>({})) as any;
    if(!response.ok||!Array.isArray(list.data)){templateState="CHECK_FAILED";return;}
    templateState=cartTemplateState(list.data);
    // Submitted to Meta once per account, and only while the automation is switched on.
    if(templateState==="NOT_FOUND"&&create&&await claimAutomation("cart_template",account+":"+CART_WA_TEMPLATE)){
      const created=await fetch(url,{method:"POST",headers,body:JSON.stringify(cartTemplateRequest),signal:AbortSignal.timeout(15000)});
      const result=await created.json().catch(()=>({})) as any;
      templateState=created.ok?String(result.status||"PENDING"):"CREATE_FAILED";
      if(!created.ok)console.warn("[cart-whatsapp] template rejected",created.status,Number(result.error?.code)||"",Number(result.error?.error_subcode)||"");
      await finishAutomation("cart_template",account+":"+CART_WA_TEMPLATE,templateState);
    }
    if(templateState==="APPROVED")nextTemplateCheck=Date.now()+3600000;
  }catch{templateState="CHECK_FAILED";}
}
export async function processCartWhatsApp(now=new Date()){
  if(!pool||busy)return;
  const cfg=marketingConfig();
  if(!cfg)return;
  busy=true;
  try{
    if(!await automationEnabled("cart_reminder"))return;
    await ready();
    await checkTemplate(cfg,true);
    // A crash mid-send leaves the outcome unknown; never send that reminder again.
    await pool.query("UPDATE b2b_wa_marketing_deliveries SET status='unknown',error_code='send_outcome_unknown',updated_at=now() WHERE kind='cart_reminder' AND status='sending' AND updated_at<now()-interval '5 minutes'");
    if(templateState!=="APPROVED"||!withinSendingHours(now)||Date.now()<blockedUntil)return;
    const due=await pool.query("SELECT c.user_id "+ELIGIBLE_CARTS+" ORDER BY c.last_activity_at LIMIT 10");
    if(!due.rowCount)return;
    // Do not use up a customer's only reminder while Meta is refusing every message.
    const health=await metaHealth(cfg).catch(()=>null);
    if(!health||health.status==="BLOCKED"){blockedUntil=Date.now()+600000;console.warn("[cart-whatsapp] waiting, Meta status",health?.status||"UNAVAILABLE");return;}
    for(const {user_id} of due.rows){
      if(!await automationEnabled("cart_reminder"))break;
      const row=(await pool.query(CLAIM_CART,[user_id])).rows[0];
      if(!row)continue;
      try{
        const wamid=await sendTemplate(cfg,row.phone,CART_WA_TEMPLATE,"tr",cartReminderComponents(row.company_name,Number(row.items)));
        await pool.query("UPDATE b2b_wa_marketing_deliveries SET status='accepted',wamid=$2,updated_at=now() WHERE id=$1",[row.id,wamid]);
      }catch(error){
        const code=error instanceof Error&&/^meta_http_4\d\d_/.test(error.message)?error.message.slice(0,120):null;
        await pool.query("UPDATE b2b_wa_marketing_deliveries SET status=$2,error_code=$3,updated_at=now() WHERE id=$1",[row.id,code?"failed":"unknown",code||"send_outcome_unknown"]);
      }
    }
  }finally{busy=false;}
}
export function startCartWhatsAppWorker(){
  if(started||!pool)return;
  started=true;
  const tick=()=>void processCartWhatsApp().catch(error=>console.error("Cart WhatsApp worker",error));
  tick();
  setInterval(tick,60000).unref?.();
}
export function registerCartWhatsAppRoutes(app:Express,requireAdmin:RequestHandler){
  app.get("/api/admin/b2b-cart-whatsapp",requireAdmin,async(_req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    try{
      await ready();
      const cfg=marketingConfig();
      if(cfg)await checkTemplate(cfg,false);
      const [due,counts,errors]=await Promise.all([
        pool!.query("SELECT count(*)::int AS n "+ELIGIBLE_CARTS),
        pool!.query("SELECT status,count(*)::int AS count FROM b2b_wa_marketing_deliveries WHERE kind='cart_reminder' GROUP BY status"),
        pool!.query("SELECT error_code FROM b2b_wa_marketing_deliveries WHERE kind='cart_reminder' AND status='failed' ORDER BY id DESC LIMIT 1"),
      ]);
      return res.json({template:cfg?templateState:"NO_CONFIG",message:CART_WA_BODY,due:due.rows[0].n,counts:counts.rows,
        lastError:errors.rowCount?describeDeliveryError(errors.rows[0].error_code):null});
    }catch(error){console.error("Cart WhatsApp overview",error);return res.status(503).json({error:"Sepet hatırlatma durumu alınamadı."});}
  });
}
