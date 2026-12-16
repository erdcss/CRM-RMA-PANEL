import test from "node:test";
import assert from "node:assert/strict";
import {orderImageUri} from "./order-image.ts";
test("relative order media uses the API origin",()=>{
  assert.equal(orderImageUri("/api/marketplace/media/"+"a".repeat(32)),"https://admin.ecalisgan.com/api/marketplace/media/"+"a".repeat(32));
});
test("existing product image snapshots and data images are retained",()=>{
  assert.equal(orderImageUri("https://admin.ecalisgan.com/product.jpg"),"https://admin.ecalisgan.com/product.jpg");
  assert.equal(orderImageUri("data:image/png;base64,AAAA"),"data:image/png;base64,AAAA");
});
test("missing and invalid URL schemes fall back to placeholder",()=>{
  for(const input of [null,"","javascript:alert(1)","file:///private/image.jpg","//example.com/image.jpg"])
    assert.equal(orderImageUri(input),null);
});
