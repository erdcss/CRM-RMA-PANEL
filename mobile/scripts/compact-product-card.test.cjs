const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
test('every product list uses the shared card with the requested stock, favourite, price and cart parts',()=>{
 const card=read('components/products/CompactProductCard.tsx');
 const rules=read('lib/product-order.ts');
 assert.match(card,/\(viewport - 2 \* spacing\.sm\) \/ 2\.5/);
 assert.match(card,/backgroundColor:'#FFFFFF'/);
 assert.match(card,/'Stokta':'Stokta Yok'/);
 assert.doesNotMatch(card,/Siparişe (açık|kapalı)|Çalışkan logo/);
 assert.match(card,/'Sepete Ekle'/);
 assert.match(card,/'Bildirim Açık':'Stok Gelince Haber Ver'/);
 assert.match(card,/heart-outline/);
 assert.match(card,/cart-outline/);
 assert.match(card,/Koli \{pack\} adet · Min\. \{minBoxes\} koli/);
 assert.match(card,/contentFit="contain"/);
 assert.match(rules,/canOrder = product\.allow_backorder === true \|\| stock >= pack \* minBoxes/);
 for(const list of ['app/(tabs)/index.tsx','app/(tabs)/products.tsx','app/(tabs)/marketplace.tsx','app/collection/[category].tsx',
   'app/marketplace/store/[slug].tsx','app/campaigns.tsx','app/flash-products.tsx','app/favorites.tsx'])
   assert.match(read(list),/<CompactProductCard/,list);
 assert.match(read('app/(tabs)/products.tsx'),/numColumns=\{2\}/);
});

test('bold text is limited to the product card',()=>{
 const walk=dir=>fs.readdirSync(path.resolve(__dirname,'..',dir),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(dir+'/'+e.name):[dir+'/'+e.name]);
 const users=['app','components','contexts','hooks','lib'].flatMap(walk).filter(f=>/\.tsx?$/.test(f)&&read(f).includes('ProductCardBoldText'));
 assert.deepEqual(users.sort(),['components/products/CompactProductCard.tsx','components/ui/AppTypography.tsx']);
});

test('standard cards replace the timer panel with an active flash circle on the right middle of the photo',()=>{
 const card=read('components/products/CompactProductCard.tsx');
 const flash=read('components/home/FlashHomeSection.tsx');
 const badge=read('components/products/FlashProductBadge.tsx');
 assert.doesNotMatch(card,/TimedCampaignNotice|Kalan stok|timedCampaignRemaining/);
 assert.match(badge,/flashBadge:\{position:'absolute',right:3,top:'50%'/);
 assert.match(badge,/borderRadius:size\/2,marginTop:-size\/2/);
 assert.match(card,/<FlashProductBadge size=\{badgeSize\}/);
 assert.match(card,/flashActive = hasTimedOffer && !expired && canOrder/);
 assert.match(card,/Boolean\(product.timed_campaign_id\)/);
 assert.match(card,/const price = expired \? null : product.price/);
 assert.match(card,/refreshRef.current\?\.\(\)/);
 assert.match(card,/AppState.addEventListener/);
 assert.match(badge,/flashBadgeText:\{[^\n]*fontWeight:'400'/);
 assert.match(flash,/<FlashCountdown endAt=\{campaign.ends_at\}/);
 assert.match(card,/aspectRatio:1/);
});


test('product detail shares the same flash badge, respects expiry and retains gallery and campaign notice',()=>{
 const detail=read('app/product/[id].tsx');
 const badge=read('components/products/FlashProductBadge.tsx');
 assert.match(detail,/showFlashBadge = !product.marketplace && Boolean\(product.timed_campaign_id\) && Boolean\(product.timed_campaign_end_at\) && !cannotOrder/);
 assert.match(detail,/<FlashProductBadge size=\{flashBadgeSize\} right=\{8\} endAt=\{product.timed_campaign_end_at\}/);
 assert.match(detail,/<TimedCampaignNotice/);
 assert.match(detail,/style=\{styles.imageCounter\}/);
 assert.match(badge,/deadline<=Date.now\(\)/);
 assert.match(badge,/pointerEvents="none"/);
 assert.match(badge,/AppState.addEventListener/);
});
