import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { b2bCategoryArtwork, b2bFeaturedCategoryCard } from "./b2b-category-artwork";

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

test("all featured categories use approved artwork and readable Turkish labels", () => {
  const cases = [
    ["Çay Makineleri", "tea-makers", "Çay Makineleri"],
    ["FIRIN", "oven", "Fırın"],
    ["ISITICI", "heater", "Isıtıcı"],
    ["KURUTMALIK", "drying-rack", "Kurutmalık"],
    ["PLASTİK CEZVE", "plastic-cezve", "Plastik Cezve"],
    ["SÜPÜRGE", "vacuum", "Süpürge"],
    ["Kişisel Bakım", "personal-care", "Kişisel Bakım"],
    ["Hırdavat ve El Aletleri", "hardware", "Hırdavat ve El Aletleri"],
    ["Ev Yaşam", "home-living", "Ev Yaşam"],
    ["Oyuncak", "toys", "Oyuncak"],
  ];
  for (const [name, file, label] of cases) {
    assert.deepEqual(b2bFeaturedCategoryCard(name), {image: `/featured-artwork-v1/${file}.webp`, label});
    assert.ok(existsSync(`public/featured-artwork-v1/${file}.webp`), `${file} artwork is missing`);
  }
  assert.equal(b2bFeaturedCategoryCard("elektronik"), null);
  assert.equal(b2bFeaturedCategoryCard("constructor"), null);
  assert.equal(b2bCategoryArtwork("Elektronik"), "/category-artwork-v1/electronics.webp");
});
