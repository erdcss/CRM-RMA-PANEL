import {test} from "node:test";
import assert from "node:assert/strict";
import {compareBalances} from "./dukkan-balance-sync";
const source={name:"Ahmet Mümtaz Ormanyalı",code:"",taxNumber:"",balance:34499,currency:"TRY" as const,page:1,evidence:"Borç bakiyesi (TL): 34.499,00"};
const party={id:12,name:"AHMET MÜMTAZ ORMANYALI",balance:"34500.00",account_code:"A12"};
test("one lira reduction produces exactly minus one adjustment",()=>{
 const [r]=compareBalances([source],[party]);assert.equal(r.status,"different");assert.equal(r.partyId,"12");assert.equal(r.before,34500);assert.equal(r.target,34499);assert.equal(r.delta,-1);
});
test("credit balances and fractional cents retain direction",()=>{
 const [r]=compareBalances([{...source,balance:-99.99}],[{...party,balance:"-100.00"}]);assert.equal(r.delta,0.01);
 assert.equal(compareBalances([{...source,balance:34500}],[party])[0].status,"equal");
});
test("unknown currencies, unclear signs, missing and conflicting identities are never actionable",()=>{
 assert.equal(compareBalances([{...source,currency:"unknown"}],[party])[0].status,"unreadable");
 assert.equal(compareBalances([{...source,balance:null}],[party])[0].status,"unreadable");
 assert.equal(compareBalances([{...source,code:"wrong"}],[party])[0].status,"unmatched");
 assert.equal(compareBalances([source],[party,{...party,id:13}])[0].status,"ambiguous");
 assert.equal(compareBalances([{...source,code:"A12"}],[party,{...party,id:13,account_code:"A13"}])[0].partyId,"12");
 assert.ok(compareBalances([source,source],[party]).every(r=>r.status==="ambiguous"));
 assert.deepEqual(compareBalances([], [party]),[]);
});
