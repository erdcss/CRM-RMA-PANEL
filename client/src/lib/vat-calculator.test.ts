import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateVat, parseQuantity, parseVatRate, searchVatProducts } from "./vat-calculator";

test("adds VAT to an excluded price and extracts it from an included one", () => {
  assert.deepEqual(calculateVat({ amount: "100", quantity: 1, rate: 20, mode: "excluded" })?.total, { net: 100, vat: 20, gross: 120 });
  assert.deepEqual(calculateVat({ amount: "120", quantity: 1, rate: 20, mode: "included" })?.total, { net: 100, vat: 20, gross: 120 });
  assert.deepEqual(calculateVat({ amount: "600", quantity: 1, rate: 20, mode: "included" })?.total, { net: 500, vat: 100, gross: 600 });
  assert.deepEqual(calculateVat({ amount: "199,99", quantity: 1, rate: 20, mode: "excluded" })?.total, { net: 199.99, vat: 40, gross: 239.99 });
});
test("VAT of several units comes from the line total", () => {
  const result = calculateVat({ amount: "0.33", quantity: 12, rate: 20, mode: "excluded" });
  assert.equal(result?.unit.vat, 0.07);
  assert.deepEqual(result?.total, { net: 3.96, vat: 0.79, gross: 4.75 });
});
test("net plus VAT always equals gross", () => {
  for (const mode of ["excluded", "included"] as const) for (const rate of [0, 1, 8.5, 10, 18, 20])
    for (let minor = 1; minor < 20000; minor += 7) {
      const total = calculateVat({ amount: minor / 100, quantity: 3, rate, mode })!.total;
      assert.equal(Math.round(total.net * 100) + Math.round(total.vat * 100), Math.round(total.gross * 100));
    }
});
test("rejects incomplete and out of range input", () => {
  for (const amount of ["", "0", "abc", "-5"]) assert.equal(calculateVat({ amount, quantity: 1, rate: 20, mode: "excluded" }), null);
  for (const value of ["", "0", "1,5", "-1"]) assert.equal(parseQuantity(value), null);
  for (const value of ["", "101", "-1", "abc", "1.234"]) assert.equal(parseVatRate(value), null);
  assert.equal(parseVatRate("8,5"), 8.5);
  assert.equal(calculateVat({ amount: "1000000000", quantity: 2, rate: 20, mode: "excluded" }), null);
});
test("product search ignores Turkish letters, case and word order", () => {
  const products = [{ name: "LORENZO 2.2LT ÇELİK KETIL", sku: "LR-1" }, { name: "Şarj Kablosu", barcode: "869123" }];
  assert.equal(searchVatProducts(products, "ketil celik")[0], products[0]);
  assert.equal(searchVatProducts(products, "SARJ")[0], products[1]);
  assert.equal(searchVatProducts(products, "869123")[0], products[1]);
  assert.deepEqual(searchVatProducts(products, "  "), []);
});
