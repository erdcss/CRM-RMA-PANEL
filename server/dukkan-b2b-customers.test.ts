import test from "node:test";
import assert from "node:assert/strict";
import {decideB2BParty} from "./dukkan-b2b-customers";
const user={id:1,company_name:"Test Firma",email:"a@example.com",tax_number:"1234567890"};
test("exact identity matches preserve existing card",()=>{assert.equal(decideB2BParty(user,[{id:2,type:"customer",name:"Test Firma",tax_number:"1234567890"}]).kind,"link");});
test("conflicting matches and name-only matches require review",()=>{assert.equal(decideB2BParty(user,[{id:2,type:"customer",name:"Test Firma"}]).kind,"conflict");assert.equal(decideB2BParty(user,[{id:2,type:"customer",name:"A",email:user.email,tax_number:"9876543210"}]).kind,"conflict");});
test("new customer creates a card only when no match",()=>assert.equal(decideB2BParty(user,[]).kind,"create"));
