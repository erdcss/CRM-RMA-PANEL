import { groupedCategoryKey } from "@shared/category-grouping";
import { b2bCategoryArtwork, b2bFeaturedCategoryCard } from "./b2b-category-artwork";
import {
  b2bCategoryHref, b2bCategoryImage, b2bSubcategoryHref, findB2BCategoryCard, matchesB2BCategory, matchesB2BSubcategory,
  type B2BHomepageCategories,
} from "./b2b-categories";
import { availableProductsFirst, homepageCategorySections } from "./b2b-homepage-products";
import type { UnifiedB2BProduct } from "./b2b-marketplace-products";

/** Fewer products than this do not fill a row; they are shown together at the end. */
export const MIN_SHELF_PRODUCTS = 4;

export type DirectorySubcategory = { id: string; title: string; href: string; image: string | null; count: number };
export type DirectoryCategory = {
  key: string;
  title: string;
  href: string;
  image: string | null;
  /** Prepared artwork fills its frame; product photos are shown whole. */
  artwork: boolean;
  products: UnifiedB2BProduct[];
  subcategories: DirectorySubcategory[];
};
export type CategoryDirectory = {
  /** Every category, for the picture grid: panel order first, then the largest. */
  categories: DirectoryCategory[];
  /** Categories with their own product row. */
  shelves: DirectoryCategory[];
  /** Products of the small categories, so no category is left without products on the page. */
  others: { categories: DirectoryCategory[]; products: UnifiedB2BProduct[] };
};

/** Panel and spreadsheet names arrive in mixed case: "hırdavat", "ÇELİK CEZVE". */
export function categoryTitle(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR").split(" ")
    .map(word => word === "ve" ? word : word.charAt(0).toLocaleUpperCase("tr-TR") + word.slice(1)).join(" ");
}

const productPhoto = (products: readonly UnifiedB2BProduct[]) => {
  for (const product of products) {
    const photo = product.image_data || product.image_url || product.images?.[0];
    if (photo) return photo;
  }
  return null;
};

export function buildCategoryDirectory(homepage: B2BHomepageCategories, products: readonly UnifiedB2BProduct[]): CategoryDirectory {
  const managed = homepage.categories.map((name): DirectoryCategory => {
    const card = findB2BCategoryCard(homepage, name);
    const items = availableProductsFirst(products.filter(product => matchesB2BCategory(product, name, card)));
    const prepared = b2bCategoryArtwork(name, card?.imageId) || b2bCategoryImage(card?.imageId);
    return {
      key: groupedCategoryKey(name), title: categoryTitle(card?.label || name), href: b2bCategoryHref(name),
      image: prepared || productPhoto(items), artwork: Boolean(prepared), products: items,
      subcategories: (card?.subcategories || []).map(item => {
        const matching = items.filter(product => matchesB2BSubcategory(product, item, name));
        return {
          id: item.id, title: categoryTitle(item.name), href: b2bSubcategoryHref(name, item.id), count: matching.length,
          image: b2bCategoryImage(item.imageId, 256) || productPhoto(matching),
        };
      }),
    };
  });
  const known = new Set(managed.map(category => category.key));
  const detected = homepageCategorySections(products, 1).filter(section => !known.has(section.key)).map((section): DirectoryCategory => {
    const prepared = b2bFeaturedCategoryCard(section.name)?.image || b2bCategoryArtwork(section.name);
    return {
      key: section.key, title: categoryTitle(section.name), href: b2bCategoryHref(section.name),
      image: prepared || productPhoto(section.products), artwork: Boolean(prepared), products: section.products, subcategories: [],
    };
  });
  // A panel category without products stays reachable, but after the ones customers can order from.
  const listed = [...managed, ...detected];
  const categories = [...listed.filter(category => category.products.length > 0), ...listed.filter(category => category.products.length === 0)];
  const small = categories.filter(category => category.products.length > 0 && category.products.length < MIN_SHELF_PRODUCTS);
  const seen = new Set<string>();
  const rest = small.flatMap(category => category.products).filter(product => {
    const id = String(product.id);
    return !seen.has(id) && Boolean(seen.add(id));
  });
  return {
    categories,
    shelves: categories.filter(category => category.products.length >= MIN_SHELF_PRODUCTS),
    others: { categories: small, products: availableProductsFirst(rest) },
  };
}

const searchable = (value: string) => value.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");

/** Finds a category by its own name or by one of its subcategories. */
export function categoryMatches(category: DirectoryCategory, query: string): boolean {
  const terms = searchable(query.trim()).split(/\s+/).filter(Boolean);
  const text = searchable([category.title, ...category.subcategories.map(item => item.title)].join(" "));
  return terms.every(term => text.includes(term));
}
