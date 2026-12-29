import type {Express,Request,RequestHandler} from "express";
import type {PoolClient} from "pg";
import {pool} from "./db";
import {ensureB2BNotificationTables} from "./b2b-notification-center";
import {ensureMobilePushTable,sendPushToUsers} from "./push-notifications";
import {restoreB2BOrderStock} from "./b2b-order-stock";
import {isValidB2BOrderId} from "./b2b-order-reference-schema";
import {allowedFulfillmentTransition,fulfillmentStatus,FULFILLMENT_LABELS,isFulfillmentStatus,type FulfillmentStatus} from "../shared/b2b-order-fulfillment";
import {checkShipment,shipmentProgress,type Shipment,type ShipmentLine} from "../shared/b2b-order-shipments";

type Mail={to:string;subject:string;text:string;html:string};
type SendMail=(mail:Mail)=>Promise<void>;
let schema:Promise<void>|null=null;
// One row per dispatched part of an order. Rows are voided, never deleted.
// Several partial shipments may notify the customer, so only the other
// statuses stay unique per order in the notification outbox.
export const B2B_SHIPMENTS_SCHEMA_SQL=`
    CREATE TABLE IF NOT EXISTS b2b_order_shipments(
      id BIGSERIAL PRIMARY KEY,order_id TEXT NOT NULL,shipment_no INTEGER NOT NULL,lines JSONB NOT NULL,note TEXT,
      created_by INTEGER NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      voided_at TIMESTAMPTZ,voided_by INTEGER,UNIQUE(order_id,shipment_no)
    );
    DO $$ BEGIN
      IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='b2b_fulfillment_events'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%partially_shipped%') THEN
        ALTER TABLE b2b_fulfillment_events DROP CONSTRAINT IF EXISTS b2b_fulfillment_events_status_check;
        ALTER TABLE b2b_fulfillment_events ADD CONSTRAINT b2b_fulfillment_events_status_check CHECK(status IN ('preparing','partially_shipped','shipped','cancelled'));
        ALTER TABLE b2b_fulfillment_events DROP CONSTRAINT IF EXISTS b2b_fulfillment_events_order_id_status_key;
      END IF;
    END $$;
    CREATE UNIQUE INDEX IF NOT EXISTS b2b_fulfillment_events_once_idx ON b2b_fulfillment_events(order_id,status) WHERE status<>'partially_shipped';
`;
export function ensureB2BFulfillmentSchema():Promise<void>{
 if(!pool)return Promise.resolve();
 if(!schema)schema=(async()=>{
   await pool!.query(`
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS fulfillment_status TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS fulfillment_updated_at TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS b2b_fulfillment_events(
      id BIGSERIAL PRIMARY KEY,order_id TEXT NOT NULL,order_number TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id INTEGER NOT NULL REFERENCES users(id),previous_status TEXT,status TEXT NOT NULL CHECK(status IN ('preparing','shipped','cancelled')),
      recipient TEXT,title TEXT NOT NULL,body TEXT NOT NULL,notification_id BIGINT,
      email_state TEXT NOT NULL DEFAULT 'pending',push_state TEXT NOT NULL DEFAULT 'pending',
      email_attempts INTEGER NOT NULL DEFAULT 0,push_attempts INTEGER NOT NULL DEFAULT 0,
      email_error TEXT,push_sent INTEGER NOT NULL DEFAULT 0,push_tokens INTEGER NOT NULL DEFAULT 0,
      retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),lease_until TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(order_id,status)
    );
    CREATE INDEX IF NOT EXISTS b2b_fulfillment_events_pending_idx ON b2b_fulfillment_events(retry_at,id)
      WHERE email_state IN ('pending','retry') OR push_state IN ('pending','retry');
   `);
   await pool!.query(B2B_SHIPMENTS_SCHEMA_SQL);
   await ensureB2BNotificationTables();
 })().catch(error=>{schema=null;throw error;});
 return schema;
}
function fail(message:string,status=409):never{throw Object.assign(new Error(message),{status});}
const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,v=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[v]||v));
const emailOK=(s:string)=>s.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
const canManage=(o:any)=>{
 const paid=(o.payment_method==="card"&&String(o.payment_status).toLowerCase()==="success")||(o.payment_method==="bank_transfer"&&String(o.payment_status).toLowerCase()==="bank_confirmed");
 return paid&&["paid","paid_stock_review","approved","confirmed","onaylandi","processing","preparing","shipped","completed","delivered","cancel_requested","cancelled","canceled"].includes(String(o.status||"").toLowerCase())&&Boolean(o.order_number)&&!/^(DEMO|TEST|SAMPLE)-/i.test(o.order_number);
};
const messages:Record<FulfillmentStatus,{title:string;body:(order:string)=>string}>={
 preparing:{title:"Siparişiniz hazırlanıyor",body:order=>order+" numaralı siparişiniz hazırlanmaya başlandı."},
 shipped:{title:"Siparişiniz sevk edildi",body:order=>order+" numaralı siparişiniz sevk edildi. Siparişlerim bölümünden teslimat bilgilerinizi takip edebilirsiniz."},
 cancelled:{title:"Siparişiniz iptal edildi",body:order=>order+" numaralı siparişiniz iptal edildi. Ödeme iadesi gerekiyorsa iade işleminin durumu hakkında ayrıca bilgi alabilirsiniz."}
};
let workerStarted=false,working=false;
const pending=(state:string)=>state==="pending"||state==="retry";
const eventColumns="id,status,previous_status,created_at,email_state,push_state,push_sent,push_tokens,email_error,email_attempts,push_attempts";
async function loadShipments(db:{query:(sql:string,params?:any[])=>Promise<{rows:any[]}>},orderId:string):Promise<Shipment[]>{
 return (await db.query("SELECT id::text AS id,shipment_no,lines,note,created_at FROM b2b_order_shipments WHERE order_id=$1 AND voided_at IS NULL ORDER BY shipment_no",[orderId])).rows;
}
async function saveShipment(c:PoolClient,orderId:string,actor:number,lines:ShipmentLine[],note:string|null){
 const r=await c.query("INSERT INTO b2b_order_shipments(order_id,shipment_no,lines,note,created_by) SELECT $1,COALESCE(MAX(shipment_no),0)+1,$2::jsonb,$3,$4 FROM b2b_order_shipments WHERE order_id=$1 RETURNING shipment_no",[orderId,JSON.stringify(lines),note,actor]);
 return Number(r.rows[0].shipment_no);
}
async function lockOrder(c:PoolClient,id:string){
 const found=(await c.query("SELECT o.*,u.email AS account_email,u.role AS account_role FROM b2b_orders o LEFT JOIN users u ON u.id=o.user_id WHERE o.id::text=$1 FOR UPDATE OF o",[id])).rows[0];
 if(!found)fail("Sipariş bulunamadı.",404);
 if(!canManage(found))fail("Yalnız ödemesi doğrulanmış gerçek siparişlerin lojistik durumu değiştirilebilir.");
 return found;
}
function assertCustomer(found:any){
 if(!Number.isSafeInteger(Number(found.user_id))||Number(found.user_id)<1||found.account_role!=="b2b_customer")fail("Sipariş sahibinin müşteri hesabı doğrulanamadı. Bildirim yanlış hesaba gönderilmedi.");
}
/** Writes the inbox message and the e-mail/push outbox row in the caller's transaction. */
async function notify(c:PoolClient,found:any,actor:number,previous:FulfillmentStatus|null,status:string,msg:{title:string;body:string},dedupe:string){
 const id=String(found.id),accountEmail=String(found.account_email||"").trim(),orderEmail=String(found.customer_email||"").trim();
 const recipient=emailOK(accountEmail)?accountEmail:(!accountEmail&&emailOK(orderEmail)?orderEmail:null);
 const inbox=await c.query(`INSERT INTO b2b_notifications(user_id,title,body,source,event_key,dedupe_key)
   VALUES($1,$2,$3,'automatic',$4,$5) ON CONFLICT(user_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO UPDATE SET dedupe_key=EXCLUDED.dedupe_key RETURNING id`,[found.user_id,msg.title,msg.body,"order_"+status,dedupe]);
 await c.query("INSERT INTO b2b_fulfillment_events(order_id,order_number,user_id,actor_id,previous_status,status,recipient,title,body,notification_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[id,found.order_number,found.user_id,actor,previous,status,recipient,msg.title,msg.body,inbox.rows[0].id]);
}
const setStatus=(c:PoolClient,id:string,status:FulfillmentStatus)=>c.query("UPDATE b2b_orders SET fulfillment_status=$2,fulfillment_updated_at=NOW() WHERE id::text=$1",[id,status]);
export function partialShipmentMessage(order:string,lines:ShipmentLine[],left:number){
 const shown=lines.slice(0,5).map(l=>"• "+l.name+": "+l.quantity+" koli");
 if(lines.length>5)shown.push("• ve "+(lines.length-5)+" ürün daha");
 return {title:"Siparişinizin bir kısmı sevk edildi",body:order+" numaralı siparişinizden şu ürünler sevk edildi:\n"+shown.join("\n")+"\nKalan "+left+" koli hazır olduğunda ayrıca gönderilecek."};
}
async function getState(orderId:string){
 const found=(await pool!.query("SELECT id,status,payment_method,payment_status,order_number,items,fulfillment_status,fulfillment_updated_at FROM b2b_orders WHERE id::text=$1",[orderId])).rows[0];
 if(!found)fail("Sipariş bulunamadı.",404);
 const history=await pool!.query("SELECT "+eventColumns+" FROM b2b_fulfillment_events WHERE order_id=$1 ORDER BY id DESC",[orderId]);
 const status=fulfillmentStatus(found),shipments=await loadShipments(pool!,orderId);
 return {status,lines:shipmentProgress(found.items,shipments,status==="shipped"),shipments,updatedAt:found.fulfillment_updated_at,manageable:canManage(found),orderStatus:found.status,events:history.rows};
}
async function drain(sendMail:SendMail){
 if(!pool||working)return;
 working=true;
 try{
  await ensureB2BFulfillmentSchema();await ensureMobilePushTable();
  for(let n=0;n<12;n++){
   const claimed=await pool.query(`
    WITH next AS (SELECT id FROM b2b_fulfillment_events
      WHERE retry_at<=NOW() AND (lease_until IS NULL OR lease_until<NOW())
      AND (email_state IN ('pending','retry') OR push_state IN ('pending','retry'))
      ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE b2b_fulfillment_events e SET lease_until=NOW()+INTERVAL '3 minutes',
      email_attempts=email_attempts+CASE WHEN email_state IN ('pending','retry') THEN 1 ELSE 0 END,
      push_attempts=push_attempts+CASE WHEN push_state IN ('pending','retry') THEN 1 ELSE 0 END
    FROM next WHERE e.id=next.id RETURNING e.*
   `);
   const job=claimed.rows[0];if(!job)break;
   // Complete each channel independently; retries never resend an acknowledged channel.
   await Promise.all([
    (async()=>{if(!pending(job.email_state))return;
     let state="sent",error:string|null=null;
     try{
      if(!emailOK(String(job.recipient||""))){state="no_email";error="Geçerli müşteri e-posta adresi yok.";}
      else{
       const body=String(job.body),subject="Çalışkan B2B · "+String(job.title);
       await sendMail({to:String(job.recipient),subject,text:body+"\n\nÇalışkan B2B",html:'<div style="font:14px/1.6 Arial,sans-serif"><h2>'+escapeHtml(String(job.title))+'</h2><p style="white-space:pre-line">'+escapeHtml(body)+'</p><p><a href="https://b2b.ecalisgan.com/">Çalışkan B2B</a></p></div>'});
      }
     }catch{state=Number(job.email_attempts)>=5?"failed":"retry";error="E-posta servisi gönderimi onaylamadı.";}
     await pool!.query("UPDATE b2b_fulfillment_events SET email_state=$2,email_error=$3 WHERE id=$1",[job.id,state,error]);
    })(),
    (async()=>{if(!pending(job.push_state))return;
     let state="sent",sent=0,tokens=0;
     try{
      const result=await sendPushToUsers([Number(job.user_id)],{title:job.title,body:job.body,data:{type:"order_"+job.status,eventKey:"order_"+job.status,notificationId:String(job.notification_id),orderNumber:job.order_number,orderId:job.order_id}});
      sent=result.sent;tokens=result.tokenCount;
      state=tokens===0?"no_device":sent===tokens?"sent":sent>0?"partial":Number(job.push_attempts)>=5?"failed":"retry";
     }catch{state=Number(job.push_attempts)>=5?"failed":"retry";}
     await pool!.query("UPDATE b2b_fulfillment_events SET push_state=$2,push_sent=$3,push_tokens=$4 WHERE id=$1",[job.id,state,sent,tokens]);
    })()
   ]);
   await pool.query("UPDATE b2b_fulfillment_events SET lease_until=NULL,retry_at=NOW()+INTERVAL '45 seconds' WHERE id=$1",[job.id]);
  }
 }catch(error){console.error("B2B fulfillment notification worker",error instanceof Error?error.message:"unknown");}
 finally{working=false;}
}
export function registerB2BFulfillmentRoutes(app:Express,requireAdmin:RequestHandler,actorId:(req:Request)=>number|undefined,sendMail:SendMail){
 const handle=(fn:(req:any,res:any)=>Promise<unknown>):RequestHandler=>(req,res)=>{void fn(req,res).catch(error=>{if(res.headersSent)return;const status=Number(error?.status)||500;if(status===500)console.error("B2B fulfillment API",error instanceof Error?error.message:"unknown");res.status(status).json({error:status===500?"Sipariş sevk işlemi tamamlanamadı.":error.message});});};
 app.get("/api/admin/orders/:id/fulfillment",requireAdmin,handle(async(req,res)=>{
  if(!pool)fail("Veritabanı bağlantısı yok.",503);
  const id=String(req.params.id||"");if(!isValidB2BOrderId(id))fail("Geçersiz sipariş.",400);
  await ensureB2BFulfillmentSchema();res.setHeader("Cache-Control","private, no-store");return res.json(await getState(id));
 }));
 app.post("/api/admin/orders/:id/fulfillment",requireAdmin,handle(async(req,res)=>{
  if(!pool)fail("Veritabanı bağlantısı yok.",503);
  const db=pool!;
  const id=String(req.params.id||""),next:unknown=req.body?.status,expected=req.body?.expectedStatus;
  if(!isValidB2BOrderId(id)||!isFulfillmentStatus(next)||!(expected===null||isFulfillmentStatus(expected)))fail("Geçersiz sevk durumu.",400);
  if(next==="cancelled"&&req.body?.confirmCancellation!==true)fail("Sipariş iptalini onaylayın.",400);
  const actor=actorId(req);if(!actor)fail("Yönetici oturumu yok.",401);
  await ensureB2BFulfillmentSchema();
  const c=await db.connect();let changed=false;
  try{
   await c.query("BEGIN");
   const found=await lockOrder(c,id);
   const previous=fulfillmentStatus(found);
   if(previous===next){await c.query("COMMIT");}
   else{
    if(previous!==expected)fail("Sipariş durumu değişti. Listeyi yenileyin.");
    if(!allowedFulfillmentTransition(previous,next))fail("Bu sevk durumu geçişine izin verilmiyor.");
    if(found.status==="cancel_requested"&&next!=="cancelled")fail("Bekleyen iptal talebini çözmeden sevk durumu değiştirilemez.");
    assertCustomer(found);
    if(next==="shipped"){
     // Finishing a partly dispatched order records what was left as its last shipment.
     const shipments=await loadShipments(c,id);
     const rest=shipmentProgress(found.items,shipments).filter(l=>l.remaining>0);
     if(shipments.length&&rest.length)await saveShipment(c,id,actor,rest.map(l=>({line:l.line,name:l.name,sku:l.sku||null,quantity:l.remaining})),null);
    }
    const msg=messages[next];
    await setStatus(c,id,next);
    if(next==="cancelled"){
     const out=new Map<string,number>();
     for(const l of shipmentProgress(found.items,await loadShipments(c,id),previous==="shipped")){
      const item=found.items[l.line],productId=String(item?.productId||"");
      const units=l.shipped===l.ordered?Number(item?.totalUnits)||l.ordered*(l.unitsPerBox||1):l.shipped*(l.unitsPerBox||1);
      if(units>0)out.set(productId,(out.get(productId)||0)+units);
     }
     await restoreB2BOrderStock(c,id,actor,out);
    }
    await notify(c,found,actor,previous,next,{title:msg.title,body:msg.body(String(found.order_number))},"order_fulfillment:"+id+":"+next);
    await c.query("COMMIT");changed=true;
   }
  }catch(error){await c.query("ROLLBACK").catch(()=>undefined);throw error;}finally{c.release();}
  // Durable outbox exists before this immediate delivery attempt. A restarted process resumes it.
  void drain(sendMail);
  return res.json({changed,...await getState(id)});
 }));
 const inTransaction=async<T>(run:(c:PoolClient)=>Promise<T>)=>{
  const c=await pool!.connect();
  try{await c.query("BEGIN");const result=await run(c);await c.query("COMMIT");return result;}
  catch(error){await c.query("ROLLBACK").catch(()=>undefined);throw error;}finally{c.release();}
 };
 const open=(found:any)=>{
  const status=fulfillmentStatus(found);
  if(status==="shipped")fail("Siparişin tamamı sevk edilmiş. Listeyi yenileyin.");
  if(status==="cancelled")fail("İptal edilmiş sipariş sevk edilemez.");
  if(found.status==="cancel_requested")fail("Bekleyen iptal talebini çözmeden sevk durumu değiştirilemez.");
  return status;
 };
 app.post("/api/admin/orders/:id/shipments",requireAdmin,handle(async(req,res)=>{
  if(!pool)fail("Veritabanı bağlantısı yok.",503);
  const id=String(req.params.id||""),expected=req.body?.expectedShipped,note=String(req.body?.note||"").trim().slice(0,500)||null;
  if(!isValidB2BOrderId(id)||!Number.isSafeInteger(expected)||expected<0)fail("Geçersiz sevkiyat.",400);
  const actor=actorId(req);if(!actor)fail("Yönetici oturumu yok.",401);
  await ensureB2BFulfillmentSchema();
  const completed=await inTransaction(async c=>{
   const found=await lockOrder(c,id),previous=open(found);
   assertCustomer(found);
   const progress=shipmentProgress(found.items,await loadShipments(c,id));
   // A repeated click or a second screen must not dispatch the same boxes again.
   if(progress.reduce((sum,l)=>sum+l.shipped,0)!==expected)fail("Sevkiyat bilgisi değişti. Sayfayı yenileyip tekrar deneyin.");
   const checked=checkShipment(progress,req.body?.lines);
   if("error" in checked)return fail(checked.error,400);
   const no=await saveShipment(c,id,actor!,checked.lines,note);
   if(checked.completes){
    await setStatus(c,id,"shipped");
    await notify(c,found,actor!,previous,"shipped",{title:messages.shipped.title,body:messages.shipped.body(String(found.order_number))},"order_fulfillment:"+id+":shipped");
   }else{
    const left=progress.reduce((sum,l)=>sum+l.remaining,0)-checked.lines.reduce((sum,l)=>sum+l.quantity,0);
    await setStatus(c,id,"preparing");
    await notify(c,found,actor!,previous,"partially_shipped",partialShipmentMessage(String(found.order_number),checked.lines,left),"order_shipment:"+id+":"+no);
   }
   return checked.completes;
  });
  void drain(sendMail);
  return res.status(201).json({completed,...await getState(id)});
 }));
 app.post("/api/admin/orders/:id/shipments/:shipmentId/void",requireAdmin,handle(async(req,res)=>{
  if(!pool)fail("Veritabanı bağlantısı yok.",503);
  const id=String(req.params.id||""),shipmentId=String(req.params.shipmentId||"");
  if(!isValidB2BOrderId(id)||!/^\d{1,18}$/.test(shipmentId))fail("Geçersiz sevkiyat.",400);
  const actor=actorId(req);if(!actor)fail("Yönetici oturumu yok.",401);
  await ensureB2BFulfillmentSchema();
  await inTransaction(async c=>{
   open(await lockOrder(c,id));
   const r=await c.query("UPDATE b2b_order_shipments SET voided_at=NOW(),voided_by=$3 WHERE id=$1 AND order_id=$2 AND voided_at IS NULL RETURNING id",[shipmentId,id,actor]);
   if(!r.rows.length)fail("Sevkiyat bulunamadı veya daha önce geri alındı.",404);
  });
  return res.json(await getState(id));
 }));
 if(!workerStarted){workerStarted=true;void drain(sendMail);setInterval(()=>void drain(sendMail),15000).unref();}
}
