/** An embedded photo is known by the hash of its content; others keep their own address. */
export type StoredImage = { embedded: true; hash: string } | { embedded: false; url: string | null };
export type ProductImageShape = { cover: StoredImage; gallery: StoredImage[] };

/** The address changes only when the photo itself changes, so browsers may keep it. */
export function productImageUrl(id: unknown, image: StoredImage, index: number | null, thumbnail: boolean): string | null {
  if (!image.embedded) return image.url;
  const query = [thumbnail ? "thumb=1" : "", index === null ? "" : "index=" + index, "v=" + image.hash].filter(Boolean).join("&");
  return "/api/b2b/product-image/" + encodeURIComponent(String(id)) + "?" + query;
}

export function productImageFields(id: unknown, shape: ProductImageShape, options: { thumbnail: boolean; gallery: "first" | "all" }) {
  const list = options.gallery === "first" ? shape.gallery.slice(0, 1) : shape.gallery;
  const images = list.map((image, index) => productImageUrl(id, image, index, options.thumbnail));
  // The cover is normally also the first gallery photo: give both the same address,
  // so it is downloaded once and never listed twice.
  const cover = shape.cover;
  const same = cover.embedded ? list.findIndex(image => image.embedded && image.hash === cover.hash) : -1;
  return { image_data: same >= 0 ? images[same] : productImageUrl(id, cover, null, options.thumbnail), images };
}
