import type {Express, Request, RequestHandler} from "express";
import {createHash, randomBytes} from "node:crypto";
import {pool} from "./db";
import {readBusinessWidgetSummary, shouldPushWidgetRefresh, type BusinessWidgetSummary} from "./business-widget-summary";
import {sendBusinessWidgetRefresh} from "./push-notifications";

const hash = (token:string) => createHash("sha256").update(token).digest("hex");
const valid = (value:unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const summary = () => readBusinessWidgetSummary(pool!);
const noStore: RequestHandler = (_req,res,next) => {res.setHeader("Cache-Control","private, no-store");next();};
export async function registerBusinessWidgetLive(app:Express, admin:RequestHandler, userId:(req:Request)=>number|undefined) {
  if(!pool)return;
  await pool.query(`CREATE TABLE IF NOT EXISTS business_widget_access (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
  )`);
  const base="/api/business-widget/live";
  // Separate opaque, revocable read-only credential. Never accepts a general admin token.
  app.post(base+"/access",noStore,admin,async(req,res)=>{
    try {
      const id=userId(req);
      if(!id)return res.sendStatus(401);
      let token=valid(req.body?.credential)?req.body.credential:randomBytes(32).toString("hex");
      const renewed=await pool!.query(`UPDATE business_widget_access SET expires_at=NOW()+INTERVAL '30 days'
        WHERE token_hash=$1 AND user_id=$2 AND expires_at>NOW()`,[hash(token),id]);
      if(!renewed.rowCount){
        token=randomBytes(32).toString("hex");
        await pool!.query("INSERT INTO business_widget_access(token_hash,user_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '30 days')",[hash(token),id]);
      }
      return res.json({...await summary(),credential:token});
    } catch(error){console.error("Widget access failed",error);return res.sendStatus(503);}
  });
  app.get(base+"/count",noStore,async(req,res)=>{
    const token=String(req.headers.authorization||"").replace(/^Bearer /i,"");
    if(!valid(token))return res.sendStatus(401);
    try{
      const active=await pool!.query(`SELECT 1 FROM business_widget_access w JOIN users u ON u.id=w.user_id
        WHERE w.token_hash=$1 AND w.expires_at>NOW() AND u.is_active=1 AND u.role IN ('admin','super_admin')`,[hash(token)]);
      if(!active.rowCount)return res.sendStatus(401);
      return res.json(await summary());
    }catch(error){console.error("Widget live count failed",error);return res.sendStatus(503);}
  });
  app.delete(base+"/access",noStore,async(req,res)=>{
    const token=String(req.headers.authorization||"").replace(/^Bearer /i,"");
    if(!valid(token))return res.sendStatus(401);
    try{await pool!.query("DELETE FROM business_widget_access WHERE token_hash=$1",[hash(token)]);return res.sendStatus(204);}
    catch{return res.sendStatus(503);}
  });
  // Counts can change via web, mobile or other workflows. Observe the canonical query,
  // notify only on changes and never put business data in the silent push payload.
  let sent:BusinessWidgetSummary|undefined;
  let lastPush=0;
  let busy=false;
  let lastCleanup=0;
  const tick=async()=>{
    if(busy)return;busy=true;
    try {
      const current=await summary();
      if(!sent)sent=current;
      else if(shouldPushWidgetRefresh(sent,current,Date.now()-lastPush)){
        // Recorded first: a push outage must not repeat the push every 15 seconds.
        sent=current;
        lastPush=Date.now();
        await sendBusinessWidgetRefresh();
      }
      if(Date.now()-lastCleanup>24*60*60*1000){
        await pool!.query("DELETE FROM business_widget_access WHERE expires_at<=NOW()");
        lastCleanup=Date.now();
      }
    }catch(error){console.error("Business widget refresh monitor failed",error);}
    finally{busy=false;}
  };
  void tick();
  setInterval(()=>void tick(),15000).unref();
}
