import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {productImageSource} from "./product-images";

const store=7,token="private-test-token";
test("private product image uses only the assigned shop URL and bearer",()=>{
  const src=productImageSource({id:42,image_url:"/api/dukkan/stores/7/products/42/image"},store,token);
  assert.deepEqual(src,{
    uri:"https://admin.ecalisgan.com/api/dukkan/stores/7/products/42/image",
    headers:{Authorization:"Bearer "+token},
  });
});
test("multi-image product selects the first protected image",()=>{
  const src=productImageSource({id:42,image_count:3},store,token);
  assert.equal(src?.uri,"https://admin.ecalisgan.com/api/dukkan/stores/7/products/42/image?index=0");
});
test("external product photos cannot receive the private bearer",()=>{
  const src=productImageSource({id:42,image_count:3,image_external_url:"https://cdn.example.org/cover.jpg"},store,token);
  assert.deepEqual(src,{uri:"https://cdn.example.org/cover.jpg"});
});
test("invalid product URLs cannot be rendered",()=>{
  assert.equal(productImageSource({id:42,image_url:"javascript:alert(1)"},store,token),null);
  assert.equal(productImageSource({id:0,image_url:"https://cdn.example.org/a.jpg"},store,token),null);
  assert.equal(productImageSource({id:42,image_url:"/api/dukkan/stores/8/products/42/image"},store,token),null);
});

test("string PostgreSQL BIGINT store id keeps authenticated product thumbnails visible",()=>{
  // node-postgres serializes BIGINT columns to strings in JSON responses.
  const src=productImageSource({id:"42",image_url:"/api/dukkan/stores/7/products/42/image",image_count:1},"7",token);
  assert.deepEqual(src,{
    uri:"https://admin.ecalisgan.com/api/dukkan/stores/7/products/42/image?index=0",
    headers:{Authorization:"Bearer "+token},
  });
});
test("string BIGINT store id also works with a bare private image path",()=>{
  const src=productImageSource({id:"42",image_url:"/api/dukkan/stores/7/products/42/image"},"7",token);
  assert.equal(src?.uri,"https://admin.ecalisgan.com/api/dukkan/stores/7/products/42/image");
});
test("missing or unsafe store identity cannot expose a private thumbnail",()=>{
  assert.equal(productImageSource({id:"42",image_count:1},"not-a-store",token),null);
  assert.equal(productImageSource({id:"42",image_count:1},"0",token),null);
  assert.equal(productImageSource({id:"42",image_count:1},"7.5",token),null);
});

// Expo's isolated app root cannot resolve source above dukkan-mobile. Keep a byte-identical mirror.
test("mobile freight validation and note formatting stay identical to shared implementation",()=>{
 assert.equal(readFileSync(new URL("./shipping-cost.ts",import.meta.url),"utf8"),readFileSync(new URL("../shared/dukkan-shipping-cost.ts",import.meta.url),"utf8"));
});
