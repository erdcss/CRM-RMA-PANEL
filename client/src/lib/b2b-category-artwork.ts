/**
 * Web-only category artwork approved for Çalışkan B2B.
 * Existing media IDs are matched so a later image upload in Admin still takes precedence.
 * Unknown category names and category-specific uploads keep the existing fallback.
 */
const artwork: Record<string, { file: string; legacyImageId?: string }> = {
  "tüm ürünler": { file: "all" },
  "elektronik": { file: "electronics", legacyImageId: "8b510a63f3339804dd4f81af70da62d3" },
  "hırdavat": { file: "hardware", legacyImageId: "9e47385a177ef97191d2b44c8e5e7b84" },
  "elektrik": { file: "electrical", legacyImageId: "c09f50a4a25f64cd167d604a18daa5fc" },
  "tekstil": { file: "textile", legacyImageId: "38540fda7674896425c076f84efc366b" },
  "plastik": { file: "plastic", legacyImageId: "7ceb44247e42ca4bd189ca5e6e2e2c8b" },
  "ev yaşam": { file: "home-living", legacyImageId: "2ddcc2a5f210f63a5976550b920b5863" },
  "çay makineleri": { file: "tea-makers" },
  "çay makinesi": { file: "tea-makers" },
  "fırın": { file: "oven" },
  "süpürge": { file: "vacuum" },
};

export function b2bCategoryArtwork(name: string, imageId?: string): string | null {
  const key = name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
  if (!Object.prototype.hasOwnProperty.call(artwork, key)) return null;
  const entry = artwork[key];
  if (imageId && /^[a-f0-9]{32}$/i.test(imageId) && imageId.toLowerCase() !== entry.legacyImageId) return null;
  return `/category-artwork-v1/${entry.file}.webp`;
}
