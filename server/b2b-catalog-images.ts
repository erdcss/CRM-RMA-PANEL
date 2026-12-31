import { pool } from "./db";
import type { ProductImageShape, StoredImage } from "./b2b-catalog-image-urls";

/**
 * Product photos are stored inside the product row as base64 text. Asking SQL
 * "is this an embedded photo?" makes Postgres read every photo again for each
 * catalog request, so the answer is remembered here per row version (xmin changes
 * with every update of the row, including its stock or price).
 */
const MAX_GALLERY = 26; // the image endpoint serves index 0-25
const MAX_SHAPES = 10_000;
const shapes = new Map<string, { version: string; shape: ProductImageShape }>();
const loading = new Map<string, Promise<void>>();

const describe = (value: string) => `CASE WHEN ${value} IS NULL THEN NULL
  WHEN LEFT(${value}, 11) = 'data:image/' THEN jsonb_build_object('h', LEFT(md5(${value}), 16))
  ELSE jsonb_build_object('u', ${value}) END`;

type Described = { h?: string; u?: string } | null;
const toStored = (value: Described): StoredImage =>
  value?.h ? { embedded: true, hash: value.h } : { embedded: false, url: value?.u ?? null };

async function loadShapes(ids: string[]) {
  const result = await pool!.query(`
    SELECT p.id::text AS id, p.xmin::text AS version,
      ${describe("p.image_data")} AS cover,
      CASE WHEN jsonb_typeof(p.images) = 'array' THEN (
        SELECT jsonb_agg(${describe("item.value")} ORDER BY item.position)
        FROM jsonb_array_elements_text(p.images) WITH ORDINALITY AS item(value, position)
        WHERE item.position <= ${MAX_GALLERY}
      ) END AS gallery
    FROM b2b_products p WHERE p.id::text = ANY($1::text[])`, [ids]);
  if (shapes.size + result.rows.length > MAX_SHAPES) shapes.clear();
  for (const row of result.rows) {
    shapes.set(row.id, { version: row.version, shape: {
      cover: toStored(row.cover),
      gallery: (Array.isArray(row.gallery) ? row.gallery : []).map(toStored),
    } });
  }
}

/** Shapes for the given rows; only new or changed rows are read from the database. */
export async function productImageShapes(rows: Array<{ id: unknown; image_version: string }>) {
  const missing = rows.filter(row => shapes.get(String(row.id))?.version !== row.image_version).map(row => String(row.id));
  if (missing.length) {
    // Simultaneous visitors after a restart share one read of the photo column.
    const key = missing.join(",");
    let task = loading.get(key);
    if (!task) {
      task = loadShapes(missing).finally(() => loading.delete(key));
      loading.set(key, task);
    }
    await task;
  }
  return (id: unknown): ProductImageShape =>
    shapes.get(String(id))?.shape ?? { cover: { embedded: false, url: null }, gallery: [] };
}
