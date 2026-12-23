import test from "node:test";
import assert from "node:assert/strict";
import {canShowPendingApplications,parsePendingApplicationCount,isPendingApplicationsWidgetUrl,pendingWidgetTimeline,parseSalesToday,canKeepWidgetTimeline,UNAVAILABLE_WIDGET_COUNT} from "./pending-widget-model.ts";
test("only actual admins and a valid numeric count, including zero",()=>{
  assert.equal(canShowPendingApplications("super_admin"),true);
  assert.equal(canShowPendingApplications("admin"),true);
  for(const role of ["b2b_seller","business_reviewer","b2b_customer",null])assert.equal(canShowPendingApplications(role),false);
  for(const count of [0,1,999])assert.equal(parsePendingApplicationCount({count}),count);
  for(const count of [undefined,null,-1,"0",1.5,Infinity])assert.equal(parsePendingApplicationCount({count}),null);
});
test("widget opens only its exact internal route",()=>{
  assert.equal(isPendingApplicationsWidgetUrl("caliskanbusiness://pending-applications"),true);
  assert.equal(isPendingApplicationsWidgetUrl("caliskanbusiness-dev://pending-applications"),true);
  assert.equal(isPendingApplicationsWidgetUrl("https://admin.ecalisgan.com"),false);
  assert.equal(isPendingApplicationsWidgetUrl("caliskanbusiness://pending-applications?other=1"),false);
});

test("19, zero and unavailable publish property-list-safe timeline entries",()=>{
  const now=Date.UTC(2026,11,22);
  for(const count of [19,0]){
    const timeline=pendingWidgetTimeline(count,"caliskanbusiness",now);
    assert.equal(timeline[0].props.count,count);
    assert.equal(timeline[1].props.count,UNAVAILABLE_WIDGET_COUNT);
    assert.equal(timeline[1].date.getTime(),now+6*60*60*1000);
    assert.ok(timeline.every(e=>Object.values(e.props).every(v=>typeof v==="string"||typeof v==="number")));
  }
  const missing=pendingWidgetTimeline(null,"caliskanbusiness",now);
  assert.equal(missing.length,1);
  assert.equal(missing[0].props.count,-1);
});

test("only a scoped credential is carried forward, unavailable/logout clears access",()=>{
 const credential="a".repeat(64);
 const t=pendingWidgetTimeline(19,"caliskanbusiness",0,credential);
 assert.equal(t[0].props.credential,credential);
 assert.equal(t[1].props.credential,credential);
 assert.equal(pendingWidgetTimeline(null,"caliskanbusiness",0)[0].props.credential,undefined);
 assert.equal(pendingWidgetTimeline(1,"caliskanbusiness",0,"admin-token")[0].props.credential,undefined);
});

test("daily sales accept zero and decimals, anything else is unavailable",()=>{
 for(const salesToday of [0,1250.5,1e6])assert.equal(parseSalesToday({salesToday}),salesToday);
 for(const salesToday of [undefined,null,-1,"10",NaN,Infinity])assert.equal(parseSalesToday({salesToday}),null);
 const t=pendingWidgetTimeline(3,"caliskanbusiness",0,undefined,1250.5);
 assert.deepEqual(t.map(e=>e.props.sales),[1250.5,-1]);
 assert.equal(pendingWidgetTimeline(3,"caliskanbusiness",0)[0].props.sales,-1);
 assert.equal(pendingWidgetTimeline(null,"caliskanbusiness",0,undefined,50)[0].props.sales,-1);
});

test("a cold start keeps only the signed-in account's own timeline",()=>{
 const own="a".repeat(64);
 assert.equal(canKeepWidgetTimeline(own,own),true);
 assert.equal(canKeepWidgetTimeline("b".repeat(64),own),false);
 assert.equal(canKeepWidgetTimeline(undefined,undefined),false);
 assert.equal(canKeepWidgetTimeline(undefined,own),false);
});
