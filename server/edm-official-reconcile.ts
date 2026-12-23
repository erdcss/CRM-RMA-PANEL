// Links invoices already sent from this panel once EDM reports them as issued.
// EDM may finish after the send request, or its reply may be lost; without this
// the official PDF reached the customer only if an admin pressed the button.
export type PendingAttempt={order_id:string;uuid:string;state:string};
export type ReconcileDeps={
  pending:()=>Promise<PendingAttempt[]>;
  link:(orderId:string,uuid:string)=>Promise<{status:number;body:Record<string,any>}>;
  now?:()=>number;
  log?:(message:string)=>void;
};
const firstDelayMs=5*60_000,maxDelayMs=60*60_000,perRun=5;

export function createOfficialLinkReconciler(deps:ReconcileDeps){
  const now=deps.now??Date.now,log=deps.log??(m=>console.log(m));
  const waits=new Map<string,{next:number;delay:number;reason:string}>();
  return async()=>{
    const rows=await deps.pending();
    const keyOf=(r:PendingAttempt)=>r.uuid+"|"+r.state;
    const live=new Set(rows.map(keyOf));
    for(const k of waits.keys())if(!live.has(k))waits.delete(k);
    let linked=0,checked=0;
    for(const row of rows){
      const key=keyOf(row),wait=waits.get(key);
      if(wait&&wait.next>now())continue;
      if(checked>=perRun)break;
      const r=await deps.link(row.order_id,row.uuid);
      // An admin operation holds the EDM lock; try again on the next run.
      if(r.status===429)break;
      checked++;
      if(r.body.linked===true){
        waits.delete(key);linked++;
        log("[EDM auto link] linked order "+row.order_id+" invoice "+r.body.number);
        continue;
      }
      const reason=r.status+" "+String(r.body.error||"");
      if(wait?.reason!==reason)log("[EDM auto link] waiting order "+row.order_id+": "+reason);
      const delay=wait?Math.min(wait.delay*2,maxDelayMs):firstDelayMs;
      waits.set(key,{next:now()+delay,delay,reason});
    }
    return {checked,linked};
  };
}

let timer:ReturnType<typeof setInterval>|undefined;
export function startOfficialLinkReconciler(deps:ReconcileDeps,intervalMs=60_000){
  if(timer||process.env.B2B_BACKGROUND_WORKERS_ENABLED!=="true"||process.env.EDM_MODE!=="production")return;
  if(process.env.VITE_APP_MODE==="b2b"||process.env.APP_SERVICE_MODE==="marketplace")return;
  const reconcile=createOfficialLinkReconciler(deps);
  let running=false;
  const run=async()=>{
    if(running)return;
    running=true;
    try{await reconcile();}
    catch(error){console.error("[EDM auto link] failed",error instanceof Error?error.message:"unknown");}
    finally{running=false;}
  };
  setTimeout(()=>void run(),20_000).unref?.();
  timer=setInterval(()=>void run(),intervalMs);
  timer.unref?.();
}
