import test from "node:test";
import assert from "node:assert/strict";
import {deliveryErrorCode,describeDeliveryError,summarizeHealth} from "./b2b-whatsapp-errors";
test("webhook error code is kept, with a safe fallback",()=>{
  assert.equal(deliveryErrorCode({errors:[{code:131042}]}),"meta_delivery_error_131042");
  assert.equal(deliveryErrorCode({}),"meta_delivery_failed");
  assert.equal(deliveryErrorCode({errors:[{code:"x'; drop"}]}),"meta_delivery_failed");
});
test("both send and delivery codes get a readable reason",()=>{
  assert.match(describeDeliveryError("meta_delivery_error_131042"),/131042.*ödeme/);
  assert.match(describeDeliveryError("meta_http_400_error_131037"),/131037.*görünen ad/);
  assert.match(describeDeliveryError("meta_delivery_error_999"),/999/);
  assert.match(describeDeliveryError("meta_delivery_failed"),/kaydedilmemiş/);
  assert.match(describeDeliveryError("aborted"),/doğrulanamadı/);
});
test("health lists only entities with a problem",()=>{
  const h=summarizeHealth({can_send_message:"BLOCKED",entities:[{entity_type:"APP",can_send_message:"AVAILABLE"},
    {entity_type:"WABA",can_send_message:"BLOCKED",errors:[{error_code:141006,error_description:"payment",possible_solution:"fix"}]},
    {entity_type:"BUSINESS",can_send_message:"LIMITED"}]});
  assert.equal(h.status,"BLOCKED");
  assert.deepEqual(h.problems.map((p:any)=>[p.entity,p.code]),[["WABA",141006],["BUSINESS",null]]);
  assert.deepEqual(summarizeHealth(undefined),{status:"UNKNOWN",problems:[]});
});
