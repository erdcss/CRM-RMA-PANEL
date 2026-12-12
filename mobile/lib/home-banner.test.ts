import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bannerDestination,bannerDisplayHeight,mobileBannerImageId} from './home-banner';

test('banner frame preserves exact 1200 × 900 (4:3) ratio on every screen',()=>{
  assert.equal(bannerDisplayHeight(1200),900);
  assert.equal(bannerDisplayHeight(400),300);
  assert.equal(bannerDisplayHeight(390),292.5);
  assert.equal(bannerDisplayHeight(320),240);
  assert.equal(bannerDisplayHeight(0),0);
  assert.equal(bannerDisplayHeight(NaN),0);
  assert.equal(bannerDisplayHeight(-10),0);
});
test('banner click resolves product, internal page and URL',()=>{
  const base={id:'x',title:'',subtitle:'',buttonText:'',imageId:''};
  assert.deepEqual(bannerDestination({...base,linkType:'product',productId:145}),{kind:'product',id:'145'});
  assert.deepEqual(bannerDestination({...base,linkType:'page',pagePath:'/(tabs)/discover'}),{kind:'page',path:'/(tabs)/discover'});
  assert.deepEqual(bannerDestination({...base,linkType:'url',externalUrl:'https://example.com/shop'}),{kind:'url',url:'https://example.com/shop'});
});
test('no arbitrary navigation from malformed target or legacy image-only banner',()=>{
  const base={id:'x',title:'',subtitle:'',buttonText:'',imageId:''};
  assert.equal(bannerDestination(base),null);
  assert.equal(bannerDestination({...base,linkType:'product',productId:-1}),null);
  assert.equal(bannerDestination({...base,linkType:'page',pagePath:'../../secret'}),null);
  assert.equal(bannerDestination({...base,linkType:'url',externalUrl:'javascript:alert(1)'}),null);
  assert.equal(bannerDestination({...base,linkType:'url',externalUrl:'http://example.com'}),null);
});

test('banner opens opaque product IDs without numeric coercion',()=>{
 const base={id:'x',title:'',subtitle:'',buttonText:'',imageId:'',linkType:'product' as const};
 for(const id of ['a5cc8310e6b740b0b3b05298202ea123','550e8400-e29b-41d4-a716-446655440000','12345678901234567890','00125'])
   assert.deepEqual(bannerDestination({...base,productId:id}),{kind:'product',id});
 for(const id of ['../admin','mp-42','0','-1','a/b'])assert.equal(bannerDestination({...base,productId:id}),null);
});

test('banner opens parent and child collections and rejects missing targets',()=>{
 const base={id:'x',title:'',subtitle:'',buttonText:'',imageId:''};
 const category='Elektrikli Ev Aletleri',subcategoryId='a'.repeat(24);
 assert.deepEqual(bannerDestination({...base,linkType:'category',category}),{kind:'category',category});
 assert.deepEqual(bannerDestination({...base,linkType:'subcategory',category,subcategoryId}),{kind:'subcategory',category,subcategoryId});
 assert.equal(bannerDestination({...base,linkType:'subcategory',category}),null);
 assert.equal(bannerDestination({...base,linkType:'category',category:'..'}),null);
});

test('mobile artwork takes priority and legacy desktop is fallback',()=>{
 const base={id:'x',title:'',subtitle:'',buttonText:'',imageId:'a'.repeat(32)};
 assert.equal(mobileBannerImageId(base),base.imageId);
 assert.equal(mobileBannerImageId({...base,mobileImageId:'b'.repeat(32)}),'b'.repeat(32));
 assert.equal(mobileBannerImageId({...base,mobileImageId:'invalid'}),base.imageId);
});
