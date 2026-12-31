import {TEA_CATEGORY_NAME,isTeaCategory} from "@shared/category-grouping";
import type { UnifiedB2BProduct } from "@/lib/b2b-marketplace-products";
import { bootFetch } from "@/lib/b2b-boot";

export type B2BSubcategory = { id: string; name: string; imageId?: string; tags: string[]; titleKeywords?: string[]; bannerImageId?:string;mobileBannerImageId?:string };
export type B2BCategoryCard = {
  category: string;
  label?: string;
  imageId?: string;
  tags?: string[];
  subcategories?: B2BSubcategory[];
};
export type RoundBottomBanner = {
  enabled:boolean;imageId:string;heroImageId:string;
  title:string;subtitle:string;badgeText:string;buttonText:string;
  backgroundColor:string;accentColor:string;textColor:string;
  circleSize:number;bottomOffset:number;productIds:string[];
  showPrices:boolean;showCountdown:boolean;endAt:string;cardStyle:'standard'|'compact';
  heroImageMode?:'full'|'background';
  heroCropPercent?:number;
};
export type HomeBanner = { id:string; title?:string; imageId:string; imageWidth?:number; imageHeight?:number; mobileImageId?:string;mobileImageWidth?:number;mobileImageHeight?:number;category?:string;subcategoryId?:string; linkType?:string; productId?:string|number|null; pagePath?:string; externalUrl?:string };
export type B2BHomepageCategories = {
  banners?: HomeBanner[];
  sliderAutoPlay?: boolean;
  sliderIntervalMs?: number;
  roundBottomBanner?:RoundBottomBanner;
  categories: string[];
  categoryCards?: B2BCategoryCard[];
};

// Case-insensitive Turkish phrase matching with normalized whitespace.
const normalize = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");

export async function loadB2BHomepageCategories(): Promise<B2BHomepageCategories> {
  const response = await bootFetch("/api/public/homepage");
  if (!response.ok) throw new Error("Kategoriler yüklenemedi");
  const data = await response.json();
  return {
    categories: Array.isArray(data?.categories)
      ? data.categories.filter((item: unknown): item is string => typeof item === "string" && Boolean(item.trim()))
      : [],
    banners: Array.isArray(data?.banners) ? data.banners.filter((b: HomeBanner) => b && [b.imageId,b.mobileImageId].some(id=>typeof id==="string"&&/^[a-f0-9]{32}$/i.test(id))) : [],
    sliderAutoPlay: data?.sliderAutoPlay !== false,
    sliderIntervalMs: Number(data?.sliderIntervalMs) || 5000,
    categoryCards: Array.isArray(data?.categoryCards) ? data.categoryCards : [],
    roundBottomBanner:data?.roundBottomBanner && typeof data.roundBottomBanner==='object'
      ? data.roundBottomBanner as RoundBottomBanner:undefined,
  };
}

export function findB2BCategoryCard(homepage: B2BHomepageCategories | undefined, name: string) {
  return (homepage?.categoryCards || []).find(item => normalize(item.category) === normalize(name));
}

/** Panel image at the size it is shown, from this site's own address (no second server connection). */
export function b2bCategoryImage(imageId?: string, width: 256 | 512 | 1024 | 1600 = 512) {
  return imageId && /^[a-f0-9]{32}$/i.test(imageId)
    ? `/api/public/homepage/media/${imageId}?w=${width}`
    : null;
}

export function b2bSubcategoryHref(category: string, id: string) {
  return "/kategori/" + encodeURIComponent(category) + "/alt/" + encodeURIComponent(id);
}

// Turkish lower-casing is slow, and a category page compares every product with every
// subcategory. Normalize each product and rule once; entries go away with their object.
function cached<K extends object, V>(build: (key: K) => V) {
  const store = new WeakMap<K, V>();
  return (key: K): V => {
    let value = store.get(key);
    if (value === undefined) { value = build(key); store.set(key, value); }
    return value;
  };
}
const normalizedList = (values?: string[] | null) => (values || []).map(normalize).filter(Boolean);
const productIndex = cached((product: UnifiedB2BProduct) => ({
  title: normalize(product.name),
  category: normalize(product.category),
  collection: normalize(product.collection_name),
  tags: normalizedList(product.tags),
  assignments: (product.manual_category_assignments || []).map(a => ({ category: normalize(a.category), subcategoryId: a.subcategoryId })),
}));
const ruleIndex = cached((rule: { tags?: string[]; titleKeywords?: string[] }) => ({
  keywords: normalizedList(rule.titleKeywords),
  tags: new Set(normalizedList(rule.tags)),
}));

export function matchesB2BSubcategory(product: UnifiedB2BProduct, item: B2BSubcategory, parent?:string) {
  const indexed = productIndex(product), rule = ruleIndex(item);
  if (parent && indexed.assignments.length) {
    const expected = normalize(parent);
    if (indexed.assignments.some(a => a.category === expected && a.subcategoryId === item.id)) return true;
  }
  if (indexed.title && rule.keywords.some(keyword => indexed.title.includes(keyword))) return true;
  return rule.tags.size > 0 && indexed.tags.some(tag => rule.tags.has(tag));
}

export function b2bCategoryHref(category: string) {
  return "/kategori/" + encodeURIComponent(category);
}

// Keep web filtering in sync with the native collection screen: category,
// collection assignment, plus all tags linked to this category in Admin.
export function matchesB2BCategory(product: UnifiedB2BProduct, name: string, card?: B2BCategoryCard) {
  const expected = normalize(name);
  if (!expected) return true;
  const indexed = productIndex(product);
  if (indexed.assignments.some(a => a.category === expected)) return true;
  if (expected === normalize(TEA_CATEGORY_NAME) && isTeaCategory(product.category)) return true;
  if (indexed.category === expected || indexed.collection === expected) return true;
  // A category also includes products matched by any title-based subcategory.
  if ((card?.subcategories || []).some(item => matchesB2BSubcategory(product, item, name))) return true;
  const allowed = card ? ruleIndex(card).tags : undefined;
  return Boolean(allowed?.size) && indexed.tags.some(tag => allowed!.has(tag));
}
