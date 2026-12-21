import test from "node:test";
import assert from "node:assert/strict";
import {canShowPendingApplications,parsePendingApplicationCount,isPendingApplicationsWidgetUrl} from "./pending-widget-model.ts";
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
