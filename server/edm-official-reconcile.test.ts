import assert from "node:assert/strict";
import {test} from "node:test";
import {createOfficialLinkReconciler,type PendingAttempt} from "./edm-official-reconcile";

test("retries with growing delays until EDM confirms, then links once",async()=>{
  let clock=0,ready=false;const calls:number[]=[],logs:string[]=[];
  let rows:PendingAttempt[]=[{order_id:"o1",uuid:"u1",state:"unknown"}];
  const run=createOfficialLinkReconciler({now:()=>clock,log:m=>logs.push(m),pending:async()=>rows,
    link:async()=>{calls.push(clock/60_000);if(!ready)return {status:409,body:{error:"henüz değil"}};rows=[];return {status:200,body:{linked:true,number:"CLB2026000000001"}};}});
  for(let minute=0;minute<=40;minute++){clock=minute*60_000;if(minute===30)ready=true;await run();}
  assert.deepEqual(calls,[0,5,15,35]);
  assert.equal(logs.filter(l=>l.includes("waiting")).length,1);
  assert.equal(logs.filter(l=>l.includes("linked order o1")).length,1);
});
test("one stuck order does not block another, and an admin lock is retried next run",async()=>{
  const rows=[{order_id:"stuck",uuid:"u1",state:"unknown"},{order_id:"ok",uuid:"u2",state:"accepted"}];
  let locked=true;const seen:string[]=[];
  const run=createOfficialLinkReconciler({now:()=>0,log:()=>{},pending:async()=>rows,
    link:async id=>{if(locked)return {status:429,body:{error:"busy"}};seen.push(id);return id==="ok"?{status:200,body:{linked:true,number:"N"}}:{status:409,body:{error:"x"}};}});
  assert.deepEqual(await run(),{checked:0,linked:0});
  locked=false;
  assert.deepEqual(await run(),{checked:2,linked:1});
  assert.deepEqual(seen,["stuck","ok"]);
});
