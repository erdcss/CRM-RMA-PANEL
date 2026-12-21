
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { BUSINESS_PRODUCT_CATALOG_SQL, selectBusinessProductImage } from "./business-product-catalog";

test("catalog projection preserves all search, price and stock fields without photos", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE b2b_products(id bigint PRIMARY KEY, sku text, name text, brand text, price numeric, stock integer, units_per_box integer, barcode text, is_active boolean, created_at timestamptz, updated_at timestamptz, image_data text, images jsonb);`);
    const photo = "data:image/png;base64," + "A".repeat(1_000_000);
    await db.query("INSERT INTO b2b_products VALUES (1,'SKU1','Ürün','Marka',120,42,6,'1234',true,now(),now(),$1,$2),(2,'SKU2','Eski','Marka',0,0,1,'5678',false,now()-interval '1 day',now(),NULL,'[]')",[photo,JSON.stringify([photo,photo])]);
    const result = await db.query(BUSINESS_PRODUCT_CATALOG_SQL);
    assert.equal(result.rows.length,2);
    assert.deepEqual(result.rows.map((r:any)=>r.id),["1","2"]);
    assert.equal((result.rows[0] as any).stock,42);
    assert.equal((result.rows[0] as any).image_deferred,true);
    assert.equal((result.rows[1] as any).is_active,false);
    assert.ok(JSON.stringify(result.rows).length < 1000);
  } finally { await db.close(); }
});

test("card image chooses the first valid gallery photo, including old imported galleries and local paths", () => {
  assert.equal(selectBusinessProductImage([null," ","/uploads/cover.jpg","https://example.com/2.jpg"],"fallback"),"/uploads/cover.jpg");
  assert.equal(selectBusinessProductImage(JSON.stringify(["https://example.com/cover.jpg"]),"data:image/png;base64,AAA"),"https://example.com/cover.jpg");
  assert.equal(selectBusinessProductImage("broken","data:image/png;base64,AAA"),"data:image/png;base64,AAA");
  assert.equal(selectBusinessProductImage([],null),null);
});
