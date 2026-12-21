import {test} from "node:test";
import assert from "node:assert/strict";
import type {PoolClient} from "pg";
import {resolveFreightSelection,isFreight,freightIdSchema,freightCardSchema} from "./dukkan-logistics";
import {resolveFreightContact} from "./dukkan-shipping-address";
test("freight card is read only within the authorized store, then snapshotted",async()=>{
 const client={query:async(sql:string,params:unknown[])=>{assert.match(sql,/store_id=\$1 AND id=\$2 AND active=true/);assert.deepEqual(params,[8,12]);return {rows:[{id:12,name:"Örnek Ambar",contact:"Yetkili",phone:"02120000000",address:"Adres",cities:"Ankara",tariff:"Koli 100 TL"}]};}} as unknown as PoolClient;
 const selected=await resolveFreightSelection(client,8,"sale","Ambar",12);
 assert.equal(selected.id,12);
 assert.deepEqual(resolveFreightContact({kind:"sale",shipping_type:"Ambar",freight_snapshot:selected.snapshot}),{freightName:"Örnek Ambar",freightPhone:"02120000000"});
 const previous={freight_company_id:12,freight_snapshot:selected.snapshot};
 assert.deepEqual(await resolveFreightSelection({} as PoolClient,8,"sale","Ambar",12,previous),selected);
 assert.deepEqual(await resolveFreightSelection({} as PoolClient,8,"sale","Kargo",null,previous),{id:null,snapshot:null});
 await assert.rejects(resolveFreightSelection({query:async()=>({rows:[]})} as unknown as PoolClient,9,"sale","Ambar",12));
 await assert.rejects(resolveFreightSelection(client,8,"purchase","Ambar",12));
 assert.equal(isFreight(" AMBAR "),true);assert.equal(freightIdSchema.parse(null),null);
});
test("existing B2B freight contact is not replaced when no directory card exists",()=>{
 assert.deepEqual(resolveFreightContact({kind:"sale",shipping_method:"freight",shipping_details:{companyName:"B2B Ambar",phone:"123"}}),{freightName:"B2B Ambar",freightPhone:"123"});
});

test("VKN is optional for existing freight cards and invalid numbers are rejected",()=>{
 assert.equal(freightCardSchema.parse({name:"Ambar"}).taxNumber,undefined);
 assert.equal(freightCardSchema.parse({name:"Ambar",taxNumber:"0012345678",taxOffice:"Örnek VD",legalName:"Örnek A.Ş."}).taxNumber,"0012345678");
 assert.equal(freightCardSchema.parse({name:"Ambar",taxNumber:""}).taxNumber,"");
 for(const taxNumber of ["123","12345678901","123456789a"]) assert.throws(()=>freightCardSchema.parse({name:"Ambar",taxNumber}));
});
