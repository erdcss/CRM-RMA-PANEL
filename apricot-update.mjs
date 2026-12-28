import fs from "node:fs";
import pg from "pg";

const { Client } = pg;
const source = JSON.parse(fs.readFileSync(new URL("./apricot_import.json", import.meta.url), "utf8"));
if (source.length !== 135) throw new Error(`Apricot kayıt sayısı beklenen 135 değil: ${source.length}`);

const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query("BEGIN");
  const store = await client.query(
    "SELECT id FROM dukkan_stores WHERE LOWER(TRIM(name))=LOWER('ÇALIŞKAN GROUP') ORDER BY id LIMIT 1",
  );
  if (!store.rows[0]) throw new Error("ÇALIŞKAN GROUP mağazası bulunamadı");
  const storeId = store.rows[0].id;
  let updatedB2B = 0;
  let updatedDukkan = 0;
  for (const item of source) {
    const b2b = await client.query(
      `UPDATE b2b_products
       SET min_order_qty=1, units_per_box=24, updated_at=NOW()
       WHERE sku=$1
       RETURNING id,sku,name,brand,category,description,price,stock,image_data,images,campaign_price`,
      [item.sku],
    );
    if (!b2b.rows[0]) throw new Error(`B2B ürünü bulunamadı: ${item.sku}`);
    updatedB2B++;
    const p = b2b.rows[0];
    const purchase = item.source_final_tl;
    const existing = await client.query(
      "SELECT id FROM dukkan_products WHERE store_id=$1 AND b2b_product_id=$2 LIMIT 1",
      [storeId, String(p.id)],
    );
    if (existing.rows[0]) {
      await client.query(
        `UPDATE dukkan_products SET
           name=$3, unit='adet', stock=96, purchase_price=$4, sale_price=$5,
           brand=$6, category=$7, description=$8, image_data=$9, images=$10::jsonb,
           units_per_box=24, min_order_qty=1, publish_b2b=TRUE, campaign_price=$11
         WHERE store_id=$1 AND id=$2`,
        [storeId, existing.rows[0].id, p.name, purchase, p.price, p.brand, p.category,
         p.description, p.image_data, JSON.stringify(p.images || []), p.campaign_price],
      );
    } else {
      const skuConflict = await client.query(
        "SELECT 1 FROM dukkan_products WHERE store_id=$1 AND sku=$2 LIMIT 1",
        [storeId, item.sku],
      );
      const sku = skuConflict.rows[0] ? `B2B-${item.sku}` : item.sku;
      await client.query(
        `INSERT INTO dukkan_products
          (store_id,sku,b2b_source_sku,name,unit,stock,purchase_price,sale_price,brand,category,
           description,image_data,images,units_per_box,min_order_qty,publish_b2b,b2b_product_id,campaign_price)
         VALUES($1,$2,$3,$4,'adet',96,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,24,1,TRUE,$13,$14)`,
        [storeId, sku, item.sku, p.name, purchase, p.price, p.brand, p.category,
         p.description, p.image_data, JSON.stringify(p.images || []), String(p.id), p.campaign_price],
      );
    }
    updatedDukkan++;
  }
  await client.query("COMMIT");
  console.log(JSON.stringify({ updatedB2B, updatedDukkan, minOrderQty: 1, unitsPerBox: 24, purchasePrice: "KDV dahil, %5 iskonto uygulanmış TL" }));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
