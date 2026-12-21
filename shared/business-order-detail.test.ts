import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("Business and server normalize the same order snapshot fields",()=>{
 assert.equal(readFileSync("shared/business-order-detail.ts","utf8"),readFileSync("business-mobile/lib/order-detail-data.ts","utf8"));
});
