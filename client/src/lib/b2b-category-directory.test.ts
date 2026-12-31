import assert from "node:assert/strict";
import test from "node:test";
import { buildCategoryDirectory, categoryMatches, categoryTitle } from "./b2b-category-directory";
import type { UnifiedB2BProduct } from "./b2b-marketplace-products";

const item = (id: number, category: string, name = "Ürün " + id, stock = 5): UnifiedB2BProduct => ({ id, name, category, stock, image_data: "/p/" + id });
const homepage = {
  categories: ["hırdavat", "Ev Yaşam", "tekstil"],
  categoryCards: [{ category: "Ev Yaşam", subcategories: [{ id: "0103cbb7f14d2495330c1b29", name: "ÇAMAŞIR KURUTMALIKLARI", tags: [], titleKeywords: ["kurutmalık"] }] }],
};
const products = [
  ...[1, 2, 3, 4].map(id => item(id, "Hırdavat", undefined, id === 1 ? 0 : 5)),
  ...[5, 6, 7].map(id => item(id, "Ev Yaşam")), item(8, "KURUTMALIK", "Çelik Kurutmalık"),
  ...[9, 10, 11, 12, 13].map(id => item(id, "TERMOS")), item(14, "Ütü"), item(15, "Excel Aktarım"),
];

test("names are readable in Turkish", () => {
  assert.equal(categoryTitle("ÇELİK  CEZVE"), "Çelik Cezve");
  assert.equal(categoryTitle("ısıtıcı"), "Isıtıcı");
  assert.equal(categoryTitle("Hırdavat Ve El Aletleri"), "Hırdavat ve El Aletleri");
});
test("panel categories come first and every category reaches the page", () => {
  const directory = buildCategoryDirectory(homepage, products);
  assert.deepEqual(directory.categories.map(c => c.title), ["Hırdavat", "Ev Yaşam", "Termos", "Kurutmalık", "Ütü", "Tekstil"]);
  assert.deepEqual(directory.shelves.map(c => c.title), ["Hırdavat", "Ev Yaşam", "Termos"]);
  assert.deepEqual(directory.others.categories.map(c => c.title), ["Kurutmalık", "Ütü"]);
  assert.deepEqual(directory.others.products.map(p => p.id), [8, 14]);
  const shown = new Set([...directory.shelves.flatMap(c => c.products), ...directory.others.products].map(p => p.id));
  assert.deepEqual([...shown].sort((a, b) => Number(a) - Number(b)), products.filter(p => p.category !== "Excel Aktarım").map(p => p.id));
});
test("sold out products go last and subcategories carry their own count and photo", () => {
  const [hardware, home] = buildCategoryDirectory(homepage, products).categories;
  assert.equal(hardware.products[hardware.products.length - 1].id, 1);
  assert.deepEqual(home.subcategories[0], { id: "0103cbb7f14d2495330c1b29", title: "Çamaşır Kurutmalıkları", href: "/kategori/Ev%20Ya%C5%9Fam/alt/0103cbb7f14d2495330c1b29", count: 1, image: "/p/8" });
});
test("category search ignores Turkish letters and looks into subcategories", () => {
  const [hardware, home] = buildCategoryDirectory(homepage, products).categories;
  assert.ok(categoryMatches(hardware, "HIRDAVAT") && categoryMatches(hardware, "hirda") && categoryMatches(home, "camasir"));
  assert.ok(!categoryMatches(hardware, "camasir"));
});
