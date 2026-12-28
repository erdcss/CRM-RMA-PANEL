import assert from "node:assert/strict";
import test from "node:test";
import { generateSupplierPassword } from "./supplier-password";

test("supplier passwords are readable, long and not repeated", () => {
  const made = new Set(Array.from({ length: 500 }, generateSupplierPassword));
  assert.equal(made.size, 500);
  for (const value of made) assert.match(value, /^[A-HJKMNP-Za-hjkmnp-z2-9]{5}(-[A-HJKMNP-Za-hjkmnp-z2-9]{5}){2}$/);
});
