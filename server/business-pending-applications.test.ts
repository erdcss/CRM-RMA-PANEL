import test from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {PENDING_APPLICATION_COUNT_SQL} from "./business-pending-applications";
test("only real pending company customer applications count",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`CREATE TABLE users(role text,application_status text,company_name text);
     INSERT INTO users VALUES ('b2b_customer','pending','Gerçek firma'),('b2b_customer','pending',NULL),
      ('b2b_customer','pending','Çalışkan B2B - Apple İnceleme'),('b2b_customer','approved','Firma'),
      ('b2b_customer','rejected','Firma'),('b2b_seller','pending','Tedarikçi'),('admin','pending','Yönetici');`);
    assert.deepEqual((await db.query(PENDING_APPLICATION_COUNT_SQL)).rows,[{count:2}]);
    await db.exec("UPDATE users SET application_status='approved'");
    assert.deepEqual((await db.query(PENDING_APPLICATION_COUNT_SQL)).rows,[{count:0}]);
  }finally{await db.close();}
});
