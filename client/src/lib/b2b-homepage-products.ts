import type { UnifiedB2BProduct } from "./b2b-marketplace-products";
import { isNewArrival, newArrivalExpiry } from "./b2b-new-arrivals";
import { groupedCategoryKey } from "@shared/category-grouping";

export type HomepageProductSections = {
  newArrivals: UnifiedB2BProduct[];
  wholesale: UnifiedB2BProduct[];
};

/**
 * Each public product belongs to exactly one homepage section.
 * Product availability is prioritized without changing relative order inside each group.
 */
export function availableProductsFirst(products: readonly UnifiedB2BProduct[]): UnifiedB2BProduct[] {
  return [...products].sort((first, second) =>
    Number(!(first.allow_backorder === true || Number(first.stock) > 0)) - Number(!(second.allow_backorder === true || Number(second.stock) > 0)));
}

export function splitHomepageProducts(
  products: readonly UnifiedB2BProduct[],
  now: number = Date.now(),
): HomepageProductSections {
  const newArrivals: UnifiedB2BProduct[] = [];
  const wholesale: UnifiedB2BProduct[] = [];
  for (const product of products) {
    if (isNewArrival(product.created_at, now)) newArrivals.push(product);
    else wholesale.push(product);
  }
  return {
    newArrivals: availableProductsFirst(newArrivals),
    wholesale: availableProductsFirst(wholesale),
  };
}

/** The next instant at which a product moves from the new section to wholesale. */
export function nextHomepageArrivalExpiry(
  products: readonly UnifiedB2BProduct[],
  now: number = Date.now(),
): number | null {
  let closest: number | null = null;
  for (const product of products) {
    if (!isNewArrival(product.created_at, now)) continue;
    const expiry = newArrivalExpiry(product.created_at);
    if (expiry !== null && (closest === null || expiry < closest)) closest = expiry;
  }
  return closest;
}

export const MIN_CATEGORY_SECTION_PRODUCTS = 6;
// Placeholder written by the spreadsheet importer, not a category for customers.
const HIDDEN_CATEGORY_KEYS = new Set(["", groupedCategoryKey("Excel Aktarım")]);

export type HomepageCategorySection = {
  key: string;
  name: string;
  products: UnifiedB2BProduct[];
};

const isAvailable = (product: UnifiedB2BProduct) =>
  product.allow_backorder === true || Number(product.stock) > 0;

/**
 * Homepage sections built from each product's own category. Spelling variants
 * ("TERMOS" / "Termos") share one section, so no product is repeated.
 * Categories with the most orderable products come first.
 */
export function homepageCategorySections(
  products: readonly UnifiedB2BProduct[],
  minimum: number = MIN_CATEGORY_SECTION_PRODUCTS,
): HomepageCategorySection[] {
  const groups = new Map<string, UnifiedB2BProduct[]>();
  for (const product of products) {
    const key = groupedCategoryKey(product.category);
    if (HIDDEN_CATEGORY_KEYS.has(key)) continue;
    const group = groups.get(key);
    if (group) group.push(product);
    else groups.set(key, [product]);
  }
  return Array.from(groups, ([key, items]) => ({
    key,
    name: key.split(" ").map(word => word.charAt(0).toLocaleUpperCase("tr-TR") + word.slice(1)).join(" "),
    products: availableProductsFirst(items),
    available: items.filter(isAvailable).length,
  }))
    .filter(section => section.products.length >= minimum)
    .sort((a, b) => b.available - a.available || b.products.length - a.products.length || a.name.localeCompare(b.name, "tr-TR"))
    .map(({ key, name, products: items }) => ({ key, name, products: items }));
}
