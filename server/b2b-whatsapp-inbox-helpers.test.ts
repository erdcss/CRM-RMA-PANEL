import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWaId,waTimestamp,isWaWindowOpen,waBody } from "./b2b-whatsapp-inbox-helpers";
test("strict phone and timestamp validation",()=>{
  assert.equal(normalizeWaId("905340432000"),"905340432000");
  assert.equal(normalizeWaId("+905340432000"),null);
  assert.equal(normalizeWaId(["123456789"]),null);
  assert.equal(waTimestamp("1001",1000000),null);
  assert.equal(waTimestamp("1000",1000000)?.getTime(),1000000);
});
test("24-hour window excludes invalid, future and exact boundary",()=>{
  const now=1000000000;
  assert.equal(isWaWindowOpen(new Date(now-86399999),now),true);
  assert.equal(isWaWindowOpen(new Date(now-86400000),now),false);
  assert.equal(isWaWindowOpen(new Date(now+1),now),false);
  assert.equal(isWaWindowOpen(null,now),false);
});
test("text and unsupported media rendering",()=>{
  assert.equal(waBody({type:"text",text:{body:"Merhaba"}}),"Merhaba");
  assert.equal(waBody({type:"image"}),"[Görsel]");
  assert.equal(waBody({type:"interactive",interactive:{button_reply:{title:"Evet"}}}),"Evet");
  assert.equal(waBody({type:"text",text:{body:"x".repeat(5000)}}).length,4096);
});
