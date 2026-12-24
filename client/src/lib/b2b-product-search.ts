import type { UnifiedB2BProduct } from "./b2b-marketplace-products";

function normalize(value: string): string {
  return value.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
}

/** Every typed word must match the name, stock code, category, collection or seller. */
export function searchB2BProducts(products: readonly UnifiedB2BProduct[], query: string): UnifiedB2BProduct[] {
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return products.filter(product => {
    const haystack = normalize([product.name, product.sku, product.category, product.collection_name, product.marketplace ? product.seller_name : "ÇALIŞKAN"].filter(Boolean).join(" "));
    return terms.every(term => haystack.includes(term));
  });
}

/** Most recently created first; unlike the 24-hour homepage section this is never empty for a dated catalog. */
export function newestB2BProducts(products: readonly UnifiedB2BProduct[], limit: number): UnifiedB2BProduct[] {
  const created = (product: UnifiedB2BProduct) => Date.parse(product.created_at || "") || 0;
  return products.filter(product => created(product) > 0).sort((a, b) => created(b) - created(a)).slice(0, limit);
}
