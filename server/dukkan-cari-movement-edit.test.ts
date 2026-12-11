import {test} from "node:test";
import assert from "node:assert/strict";
import {movementEditable,movementToken,movementEditSchema,editCariMovement} from "./dukkan-cari-movement-edit";
import type {PoolClient} from "pg";
test("invoice and voided records cannot be edited directly",()=>{
 assert.equal(movementEditable({invoice_id:1}),false);
 assert.equal(movementEditable({archived_kind:"sale"}),false);
 assert.equal(movementEditable({archived_kind:"purchase"}),false);
 assert.equal(movementEditable({voided_at:"2026-12-11"}),false);
 assert.equal(movementEditable({payment_id:1,payment_exists:true,payment_shared:true}),false);
 assert.equal(movementEditable({archived_kind:"collection"}),true);
 assert.equal(movementEditable({archived_kind:"payment"}),true);
});
test("amount, date and single direction are validated; reason is optional",()=>{
 const valid={token:"a".repeat(64),date:"2026-12-11",debit:0,credit:7000,description:"ÖDEME (POS)",reason:"Tutar düzeltme"};
 assert.equal(movementEditSchema.safeParse(valid).success,true);
 assert.equal(movementEditSchema.parse({...valid,reason:""}).reason,"");
 assert.equal(movementEditSchema.parse({...valid,reason:undefined}).reason,"");
 assert.equal(movementEditSchema.parse({...valid,reason:"  "}).reason,"");
 for(const patch of [{date:"2026-02-31"},{debit:5},{credit:1.123},{reason:"x".repeat(501)},{credit:-1}])assert.equal(movementEditSchema.safeParse({...valid,...patch}).success,false);
});
test("bank collection edits synchronize payment and ledger and retain audit evidence",async()=>{
 const row={id:1,debit:"0.00",credit:"7000.00",description:"Tahsilat",document_date:"2026-12-11",payment_id:2,payment_exists:true,payment_shared:false,payment_amount:"7000.00",payment_direction:"collection",payment_method:"bank",payment_bank_id:3,bank_snapshot:[{id:4,bank_id:3,amount:"7000.00"}]};
 const calls:{sql:string;args:any[]}[]=[];
 const client={query:async(sql:string,args:any[])=>{calls.push({sql,args});return {rowCount:1,rows:[sql.startsWith("SELECT e.id,e.debit")?row:{id:1,payment_id:2}]};}} as unknown as PoolClient;
 const change={token:movementToken(row),date:"2026-12-10",debit:0,credit:6999,description:"Tahsilat",reason:"Bir TL düzeltme"};
 await editCariMovement(client,1,1,1,1,change);
 assert.equal(calls.find(x=>x.sql.startsWith("UPDATE dukkan_bank_movements"))?.args[2],6999);
 assert.equal(calls.find(x=>x.sql.startsWith("UPDATE dukkan_payments"))?.args[3],6999);
 assert.equal(calls.find(x=>x.sql.startsWith("UPDATE dukkan_cari_entries"))?.args[4],6999);
 assert.ok(calls.some(x=>x.sql.startsWith("INSERT INTO dukkan_cari_movement_audit")));
 calls.length=0;
 await assert.rejects(editCariMovement(client,1,1,1,1,{...change,token:"b".repeat(64)}),/Hareket değişmiş/);
 assert.equal(calls.some(x=>x.sql.startsWith("UPDATE")),false);
});
