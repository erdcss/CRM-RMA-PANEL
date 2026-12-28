import fs from "node:fs";
import pg from "pg";

const { Client } = pg;
const source = JSON.parse(fs.readFileSync(new URL("./apricot_import.json", import.meta.url), "utf8"));
if (source.length !== 135) throw new Error(`Apricot kayıt sayısı beklenen 135 değil: ${source.length}`);

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  await client.query("BEGIN");
  for (const item of source) {
    const image = item.images?.[0] ?? null;
    await client.query(
      `INSERT INTO b2b_products
        (sku,name,brand,category,description,price,stock,min_order_qty,units_per_box,
         image_data,images,is_active,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,TRUE,NOW())
       ON CONFLICT (sku) DO UPDATE SET
         name=EXCLUDED.name,
         brand=EXCLUDED.brand,
         price=EXCLUDED.price,
         stock=EXCLUDED.stock,
         min_order_qty=EXCLUDED.min_order_qty,
         units_per_box=EXCLUDED.units_per_box,
         image_data=EXCLUDED.image_data,
         images=EXCLUDED.images,
         is_active=TRUE,
         updated_at=NOW()`,
      [
        item.sku,
        item.name,
        item.brand,
        "Apricot",
        `Bayi Teknoloji listesi | Model: ${item.model}`,
        item.price,
        item.stock,
        item.min_order_qty,
        item.units_per_box,
        image,
        JSON.stringify(item.images ?? []),
      ],
    );
  }
  await client.query("COMMIT");
  console.log(JSON.stringify({ imported: source.length, stock: 96, minOrderQty: 24, unitsPerBox: 24 }));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
