import test from "node:test";
import assert from "node:assert/strict";
import { normalizeOrderLine, sumKnown, paymentLabel, deliveryLabel, paymentStatusLabel } from "./order-detail-data.ts";

test("real B2B snapshot: quantity is boxes, unitPrice is per unit", () => {
  assert.deepEqual(normalizeOrderLine({quantity: 2, unitsPerBox: 6, totalUnits: 12, unitPrice: 85, total: 1020}),
    {boxes: 2, unitsPerBox: 6, totalUnits: 12, price: 85, total: 1020});
});
test("supplier's safe projection uses boxes and price", () => {
  assert.deepEqual(normalizeOrderLine({boxes: "3", unitsPerBox: "4", price: "12.50", total: "150"}),
    {boxes: 3, unitsPerBox: 4, totalUnits: 12, price: 12.5, total: 150});
});
test("legacy unit quantity is never mislabeled as a box count", () => {
  assert.deepEqual(normalizeOrderLine({quantity: 2, price: 590, total: 1180}),
    {boxes: null, unitsPerBox: null, totalUnits: 2, price: 590, total: 1180});
});
test("zero is preserved; missing values do not become fictitious zero prices", () => {
  assert.equal(normalizeOrderLine({quantity: 3, price: 50, total: 0}).total, 0);
  assert.equal(normalizeOrderLine({quantity: 3}).total, null);
  assert.equal(normalizeOrderLine({boxes: 3}).totalUnits, null);
  assert.equal(sumKnown([100, null]), null);
  assert.equal(sumKnown([0, 10.2, 0.3]), 10.5);
});
test("recorded total units and recorded monetary totals take precedence", () => {
  assert.equal(normalizeOrderLine({quantity: 2, unitsPerBox: 6, totalUnits: 10, unitPrice: 100, total: 950}).totalUnits, 10);
  assert.equal(normalizeOrderLine({quantity: 2, unitsPerBox: 6, totalUnits: 10, unitPrice: 100, total: 950}).total, 950);
});
test("shipping and payment labels do not invent unknown methods", () => {
  assert.equal(deliveryLabel("freight"), "Ambar / Nakliye");
  assert.equal(deliveryLabel("cargo"), "PTT Kargo / Kargo");
  assert.equal(deliveryLabel(""), "Belirtilmedi");
  assert.equal(paymentLabel("unknown"), "Belirtilmedi");
  assert.equal(paymentStatusLabel("customer_reported_paid"), "Havale kontrolü bekleniyor");
});

test("explicit package data is recovered only from exactly divisible recorded quantities",()=>{
  assert.deepEqual(normalizeOrderLine({boxes:2,totalUnits:12,unitPrice:85}),{boxes:2,unitsPerBox:6,totalUnits:12,price:85,total:1020});
  assert.equal(normalizeOrderLine({unitsPerBox:6,totalUnits:12}).boxes,2);
  assert.equal(normalizeOrderLine({boxes:3,totalUnits:10}).unitsPerBox,null);
});
