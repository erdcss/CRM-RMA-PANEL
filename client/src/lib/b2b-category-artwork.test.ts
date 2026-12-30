import assert from "node:assert/strict";
import test from "node:test";
import { b2bCategoryArtwork } from "./b2b-category-artwork";

test("all approved category names resolve to the matching artwork", () => {
  const cases = [
    ["Tüm Ürünler", "all"], ["ELEKTRONİK", "electronics"],
    ["HIRDAVAT", "hardware"], ["Elektrik", "electrical"], ["Tekstil", "textile"],
    ["Plastik", "plastic"], ["Ev  Yaşam", "home-living"],
    ["Çay Makineleri", "tea-makers"], ["FIRIN", "oven"], ["SÜPÜRGE", "vacuum"],
  ];
  for (const [name, file] of cases) {
    assert.equal(b2bCategoryArtwork(name), `/category-artwork-v1/${file}.webp`);
  }
});

test("existing legacy art is replaced but a new admin image remains authoritative", () => {
  assert.equal(b2bCategoryArtwork("elektronik", "8b510a63f3339804dd4f81af70da62d3"), "/category-artwork-v1/electronics.webp");
  assert.equal(b2bCategoryArtwork("elektronik", "11111111111111111111111111111111"), null);
  assert.equal(b2bCategoryArtwork("fırın", "11111111111111111111111111111111"), null);
  assert.equal(b2bCategoryArtwork("Kişisel Bakım"), null);
  assert.equal(b2bCategoryArtwork("constructor"), null);
});
