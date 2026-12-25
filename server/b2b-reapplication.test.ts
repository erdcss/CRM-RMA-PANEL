import test from "node:test";
import assert from "node:assert/strict";
import {b2bRegistrationConflictMessage,canReapplyB2B,rejectionEmail} from "./b2b-application-rejection";

const rejected={role:"b2b_customer",applicationStatus:"rejected",isActive:0,taxNumber:"1111111111"};

test("rejected applicant may reapply regardless of the previous tax number",()=>{
  assert.equal(canReapplyB2B(rejected),true);
});
test("pending, approved, active and non-B2B accounts cannot be overwritten",()=>{
  assert.equal(canReapplyB2B({...rejected,applicationStatus:"pending"}),false);
  assert.equal(canReapplyB2B({...rejected,applicationStatus:"approved",isActive:1}),false);
  assert.equal(canReapplyB2B({...rejected,isActive:1}),false);
  assert.equal(canReapplyB2B({...rejected,role:"super_admin"}),false);
});
test("only a pending application is reported as under review",()=>{
  assert.match(b2bRegistrationConflictMessage({...rejected,applicationStatus:"pending"}),/inceleniyor/);
  assert.match(b2bRegistrationConflictMessage({...rejected,applicationStatus:"approved"}),/zaten kayıtlı/);
});
test("rejection email allows correcting the tax number",()=>{
  const mail=rejectionEmail({reason:"Vergi numarası hatalı"});
  for(const body of [mail.text,mail.html]){
    assert.doesNotMatch(body,/ve vergi numarasıyla/);
    assert.match(body,/doğru numarayı yazabilirsiniz/);
  }
});
