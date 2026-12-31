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

/** Artwork for the homepage featured rail; names and ordering still come from Admin. */
const featuredArtwork: Record<string, { file: string; label: string }> = {
  "çay makineleri": { file: "tea-makers", label: "Çay Makineleri" },
  "çay makinesi": { file: "tea-makers", label: "Çay Makinesi" },
  "fırın": { file: "oven", label: "Fırın" },
  "ısıtıcı": { file: "heater", label: "Isıtıcı" },
  "kurutmalık": { file: "drying-rack", label: "Kurutmalık" },
  "plastik cezve": { file: "plastic-cezve", label: "Plastik Cezve" },
  "süpürge": { file: "vacuum", label: "Süpürge" },
  "kişisel bakım": { file: "personal-care", label: "Kişisel Bakım" },
  "hırdavat ve el aletleri": { file: "hardware", label: "Hırdavat ve El Aletleri" },
  "ev yaşam": { file: "home-living", label: "Ev Yaşam" },
  "oyuncak": { file: "toys", label: "Oyuncak" },
};

export function b2bFeaturedCategoryCard(name: string): { image: string; label: string } | null {
  const key = name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
  if (!Object.prototype.hasOwnProperty.call(featuredArtwork, key)) return null;
  const {file, label} = featuredArtwork[key];
  return {image: `/featured-artwork-v1/${file}.webp`, label};
}
