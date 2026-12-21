import test from "node:test";
import assert from "node:assert/strict";
import {freightTaxFields} from "./freight-turmob";
const address={type:"Merkez",address:"Örnek sokak",district:"Bağcılar",city:"İstanbul"};
const matched={identityMatched:true,status:{code:"",description:"",state:"Başarılı"},record:{name:"Örnek A.Ş.",taxOffice:"Örnek VD",addresses:[address]}};
test("a single matched address is filled automatically",()=>assert.deepEqual(freightTaxFields(matched),{legalName:"Örnek A.Ş.",taxOffice:"Örnek VD",address:"Örnek sokak / Bağcılar / İstanbul"}));
test("unmatched or ambiguous identity never fills fields",()=>assert.equal(freightTaxFields({...matched,identityMatched:false}),null));
test("multiple complete addresses require explicit selection",()=>{const p={...matched,record:{...matched.record,addresses:[address,{...address,address:"İkinci sokak"}]}};assert.equal(freightTaxFields(p)?.address,"");assert.match(freightTaxFields(p,1)?.address||"",/İkinci sokak/);});
test("missing street does not replace existing address",()=>assert.equal(freightTaxFields({...matched,record:{...matched.record,addresses:[{...address,address:""}]}})?.address,""));
