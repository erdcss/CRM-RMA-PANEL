import test from "node:test";
import assert from "node:assert/strict";
import { productImageFields, type ProductImageShape } from "./b2b-catalog-image-urls";
import { footerWithImageUrls, isFooterImageField, requestedImageWidth } from "./b2b-public-images";

const photo = (hash: string) => ({ embedded: true as const, hash });
const link = (url: string | null) => ({ embedded: false as const, url });
const shape: ProductImageShape = { cover: photo("a".repeat(16)), gallery: [photo("a".repeat(16)), photo("b".repeat(16)), link("https://cdn.example/x.jpg")] };

test("catalog photos are addresses that change only with the photo", () => {
  const list = productImageFields("p1", shape, { thumbnail: true, gallery: "first" });
  assert.deepEqual(list.images, ["/api/b2b/product-image/p1?thumb=1&index=0&v=" + "a".repeat(16)]);
  // The cover equals the first gallery photo: one address, one download.
  assert.equal(list.image_data, list.images[0]);
  assert.ok(!JSON.stringify(list).includes("data:image"));
});
test("the product page keeps gallery order, positions and outside links", () => {
  const page = productImageFields("p1", shape, { thumbnail: false, gallery: "all" });
  assert.deepEqual(page.images.slice(1), ["/api/b2b/product-image/p1?index=1&v=" + "b".repeat(16), "https://cdn.example/x.jpg"]);
  const own = productImageFields("p1", { ...shape, cover: photo("c".repeat(16)) }, { thumbnail: false, gallery: "all" });
  assert.equal(own.image_data, "/api/b2b/product-image/p1?v=" + "c".repeat(16));
  assert.deepEqual(productImageFields("p2", { cover: link(null), gallery: [] }, { thumbnail: true, gallery: "first" }), { image_data: null, images: [] });
});
test("footer settings carry addresses, and only known fields and sizes are served", () => {
  const footer = { appStoreImage: "data:image/png;base64,AAAA", googlePlayImage: "https://cdn.example/g.png", appStoreBannerImage: "", instagram: "https://instagram.com/x" };
  assert.deepEqual(footerWithImageUrls(footer, 7), { ...footer, appStoreImage: "/api/public/b2b-footer-image/appStoreImage?v=7" });
  assert.equal(isFooterImageField("appStoreImage", Object.keys(footer)), true);
  assert.equal(isFooterImageField("instagram", Object.keys(footer)), false);
  assert.equal(isFooterImageField("otherImage", Object.keys(footer)), false);
  assert.equal(requestedImageWidth("512"), 512);
  for (const value of ["513", "99999", "", undefined, ["512"]]) assert.equal(requestedImageWidth(value), null);
});
