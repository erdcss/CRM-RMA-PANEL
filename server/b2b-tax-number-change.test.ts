import test from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {normalizeTaxNumber} from "../shared/tax-number";
import {changeB2BTaxNumber} from "./b2b-tax-number-change";

test("Tax numbers are accepted only with valid check digits",()=>{
  assert.equal(normalizeTaxNumber("123 456 7890"),"1234567890");
  assert.equal(normalizeTaxNumber("1234567891"),null);
  assert.equal(normalizeTaxNumber("10000000146"),"10000000146");
  assert.equal(normalizeTaxNumber("10000000147"),null);
  for(const value of ["","abc",null,1234567890])assert.equal(normalizeTaxNumber(value),null);
});
test("Only inactive applications can get a corrected, unused tax number",async()=>{
  const db=new PGlite();
  await db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,role TEXT,company_name TEXT,tax_number TEXT UNIQUE,tax_office TEXT,tax_verified INTEGER,application_status TEXT,is_active INTEGER);
    INSERT INTO users VALUES(1,'b2b_customer','A','1111111111','Eski',1,'rejected',0),(2,'b2b_customer','B','2222222222','X',1,'approved',1),(3,'b2b_customer','C','3333333333',NULL,0,'pending',0)`);
  const run=(id:number,taxNumber:string)=>changeB2BTaxNumber(db,{id,actor:9,taxNumber});
  const row=async(id:number)=>(await db.query<any>("SELECT tax_number,tax_office,tax_verified,application_status FROM users WHERE id=$1",[id])).rows[0];
  assert.deepEqual(await run(1,"1234567890"),{ok:true,taxNumber:"1234567890",changed:true});
  assert.deepEqual(await row(1),{tax_number:"1234567890",tax_office:null,tax_verified:0,application_status:"rejected"});
  assert.equal(((await run(3,"2222222222")) as any).status,409);
  assert.equal((await row(3)).tax_number,"3333333333");
  assert.equal(((await run(2,"4444444444")) as any).status,409);
  assert.equal((await row(2)).tax_number,"2222222222");
  assert.equal(((await run(7,"4444444444")) as any).status,404);
  assert.deepEqual(await run(1,"1234567890"),{ok:true,taxNumber:"1234567890",changed:false});
  const audit=(await db.query<any>("SELECT customer_id,admin_id,old_tax_number,new_tax_number,old_tax_office,old_verified FROM b2b_tax_number_change_audit")).rows;
  assert.deepEqual(audit,[{customer_id:1,admin_id:9,old_tax_number:"1111111111",new_tax_number:"1234567890",old_tax_office:"Eski",old_verified:true}]);
  await db.close();
});
