import test from "node:test";
import assert from "node:assert/strict";
import {CART_WA_BODY,CART_WA_TEMPLATE,cartReminderComponents,cartTemplateRequest,cartTemplateState,withinSendingHours} from "./b2b-cart-whatsapp-rules";
test("sending hours follow Turkish time",()=>{
  assert.equal(withinSendingHours(new Date("2026-12-30T05:59:00Z")),false);
  assert.equal(withinSendingHours(new Date("2026-12-30T06:00:00Z")),true);
  assert.equal(withinSendingHours(new Date("2026-12-30T16:59:00Z")),true);
  assert.equal(withinSendingHours(new Date("2026-12-30T17:00:00Z")),false);
  assert.equal(withinSendingHours(new Date("2026-12-30T21:30:00Z")),false);
});
test("template state needs the exact name, language and text",()=>{
  const ok={name:CART_WA_TEMPLATE,language:"tr",status:"APPROVED",components:[{type:"BODY",text:CART_WA_BODY}]};
  assert.equal(cartTemplateState([ok]),"APPROVED");
  assert.equal(cartTemplateState([{...ok,language:"en"}]),"NOT_FOUND");
  assert.equal(cartTemplateState([{...ok,components:[{type:"BODY",text:"x"}]}]),"BODY_MISMATCH");
  assert.equal(cartTemplateRequest.category,"MARKETING");
});
test("parameters are single line and never empty",()=>{
  const p=(c:unknown,n:number)=>cartReminderComponents(c,n)[0].parameters.map(x=>x.text);
  assert.deepEqual(p(" A\n  B\tLtd ",3),["A B Ltd","3"]);
  assert.deepEqual(p(null,0),["değerli müşterimiz","1"]);
});
