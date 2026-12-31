import assert from "node:assert/strict";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {CARI_IDENTIFIER_SCHEMA_SQL,CARI_IDENTIFIER_BACKFILL_SQL,CARI_IDENTIFIER_COUNTS_SQL} from "./dukkan-cari-identifiers";

test("cari identifiers backfill all stores, keep imported numbers, and generate stable collision-safe numbers on every insert", async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      CREATE TABLE dukkan_parties(
        id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL, type TEXT NOT NULL,
        name TEXT NOT NULL, source_cari_no TEXT, account_code TEXT);
      CREATE UNIQUE INDEX dukkan_parties_source_cari_unique ON dukkan_parties(store_id,source_cari_no) WHERE source_cari_no IS NOT NULL;
      INSERT INTO dukkan_parties(store_id,type,name,source_cari_no,account_code) VALUES
        (1,'customer','Imported collision','CARI-000002','HK-000002'),
        (1,'customer','Missing both',NULL,' '),
        (1,'supplier','Missing one','EXTERNAL-17',NULL),
        (2,'both','Other store',NULL,NULL),
        (1,'supplier','Legacy 120','EXTERNAL-18','120'),
        (1,'customer','Legacy 120 duplicate','EXTERNAL-19','120');
    `);
    await db.exec("BEGIN");
    await db.exec(CARI_IDENTIFIER_SCHEMA_SQL);
    assert.deepEqual((await db.query(CARI_IDENTIFIER_COUNTS_SQL)).rows[0],{total:6,missing_cari_no:2,missing_account_code:3});
    assert.equal((await db.query(CARI_IDENTIFIER_BACKFILL_SQL)).rows[0].updated,3);
    assert.deepEqual((await db.query(CARI_IDENTIFIER_COUNTS_SQL)).rows[0],{total:6,missing_cari_no:0,missing_account_code:0});
    await db.exec("COMMIT");
    const read=async(id:number)=>(await db.query("SELECT source_cari_no,account_code FROM dukkan_parties WHERE id=$1",[id])).rows[0];
    assert.deepEqual(await read(1),{source_cari_no:"CARI-000002",account_code:"HK-000002"});
    assert.deepEqual(await read(2),{source_cari_no:"CARI-000002-1",account_code:"HK-000002-1"});
    assert.deepEqual(await read(3),{source_cari_no:"EXTERNAL-17",account_code:"HK-000003"});
    assert.deepEqual(await read(4),{source_cari_no:"CARI-000004",account_code:"HK-000004"});
    assert.equal((await read(5)).account_code,"120");
    assert.equal((await read(6)).account_code,"120");

    // Reapplying the schema/backfill is repeat-safe and never renumbers old cards.
    await db.exec("BEGIN");
    await db.exec(CARI_IDENTIFIER_SCHEMA_SQL);
    assert.equal((await db.query(CARI_IDENTIFIER_BACKFILL_SQL)).rows[0].updated,0);
    await db.exec("COMMIT");
    await db.query("UPDATE dukkan_parties SET source_cari_no=NULL,account_code='' WHERE id=2");
    assert.deepEqual(await read(2),{source_cari_no:"CARI-000002-1",account_code:"HK-000002-1"});

    const created=(await db.query("INSERT INTO dukkan_parties(store_id,type,name) VALUES(1,'customer','New from B2B') RETURNING source_cari_no,account_code")).rows[0];
    assert.deepEqual(created,{source_cari_no:"CARI-000007",account_code:"HK-000007"});
    const custom=(await db.query("INSERT INTO dukkan_parties(store_id,type,name,source_cari_no,account_code) VALUES(1,'supplier','New from Excel','EXT-8','320') RETURNING source_cari_no,account_code")).rows[0];
    assert.deepEqual(custom,{source_cari_no:"EXT-8",account_code:"320"});
    await assert.rejects(db.query("INSERT INTO dukkan_parties(store_id,type,name,account_code) VALUES(1,'customer','Duplicate generated code','HK-000007')"),(error:any)=>error.code==="23505");
    const large=(await db.query("INSERT INTO dukkan_parties(id,store_id,type,name) VALUES(1000000,2,'both','Large id') RETURNING source_cari_no,account_code")).rows[0];
    assert.deepEqual(large,{source_cari_no:"CARI-1000000",account_code:"HK-1000000"});
    assert.deepEqual((await db.query("SELECT count(*)::integer AS missing FROM dukkan_parties WHERE source_cari_no IS NULL OR account_code IS NULL")).rows[0],{missing:0});
  }finally{await db.close();}
});
