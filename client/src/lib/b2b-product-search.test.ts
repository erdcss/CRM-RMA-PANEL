import assert from "node:assert/strict";
import test from "node:test";
import { newestB2BProducts, searchB2BProducts } from "./b2b-product-search";
import { withRecent } from "./b2b-recent-activity";

const products = [
  { id: 1, name: "Işıklı Şarj Kablosu", sku: "KBL-01", created_at: "2026-11-01T10:00:00Z" },
  { id: "mp-2", name: "Kulaklık", sku: "KLK-7", marketplace: true, seller_name: "Örnek Tedarik", created_at: "2026-12-01T10:00:00Z" },
  { id: 3, name: "Adaptör", sku: "ADP", created_at: null },
];
const ids = (list: { id: number | string }[]) => list.map(item => item.id);

test("matches Turkish letters, stock codes and sellers", () => {
  assert.deepEqual(ids(searchB2BProducts(products, "isikli sarj")), [1]);
  assert.deepEqual(ids(searchB2BProducts(products, "klk-7")), ["mp-2"]);
  assert.deepEqual(ids(searchB2BProducts(products, "ornek")), ["mp-2"]);
  assert.deepEqual(ids(searchB2BProducts(products, "çalışkan")), [1, 3]);
  assert.deepEqual(searchB2BProducts(products, "kablo yok"), []);
});

test("lists newest products first and skips undated ones", () => {
  assert.deepEqual(ids(newestB2BProducts(products, 10)), ["mp-2", 1]);
  assert.deepEqual(ids(newestB2BProducts(products, 1)), ["mp-2"]);
});

test("recent entries are unique, trimmed, newest first and limited", () => {
  assert.deepEqual(withRecent(["kablo", "IŞIK"], "  ışık ", 5), ["ışık", "kablo"]);
  assert.deepEqual(withRecent(["a", "b"], "c", 2), ["c", "a"]);
  assert.deepEqual(withRecent(["a"], "   ", 2), ["a"]);
});
