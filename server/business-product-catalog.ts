// Keep large legacy base64 galleries out of the initial response.
export const BUSINESS_PRODUCT_CATALOG_SQL = `
  SELECT id::text AS id, sku, name, brand, price, stock, units_per_box,
         barcode, is_active, updated_at AS image_version, TRUE AS image_deferred
  FROM b2b_products
  ORDER BY created_at DESC, id DESC
`;

export function selectBusinessProductImage(images: unknown, cover: unknown): string | null {
  if (typeof images === "string") {
    try { images = JSON.parse(images); } catch { images = []; }
  }
  const candidates = [...(Array.isArray(images) ? images : []), cover];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const uri = candidate.trim();
    if (/^(https?:\/\/|\/uploads\/|data:image\/)/i.test(uri)) return uri;
  }
  return null;
}
