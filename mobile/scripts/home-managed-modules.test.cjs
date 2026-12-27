const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(base,p),'utf8');

test('Admin managed home modules render actual content and preserve previously working modules',()=>{
 const screen=read('app/(tabs)/index.tsx');
 const modules=read('components/home/ManagedHomeSections.tsx');
 const api=read('lib/api.ts');
 for(const id of ['actions','flash','special','reorder','videos','bestsellers','brands']){
  assert.ok(modules.includes(`case '${id}':`),'missing app module '+id);
  assert.ok(api.includes(id),'missing typed module '+id);
 }
 assert.ok(screen.includes('<ManagedHomeSections'), 'home must render server-managed sections');
 assert.ok(screen.includes('setHomeSections(homepage.homeSections'), 'home must sync admin settings');
 assert.ok(screen.includes('setBestSellerProductIds(homepage.bestSellerProductIds'));
 assert.ok(screen.includes('homeHeader.enabled'), 'header visibility must be configurable');
 assert.ok(screen.includes('branding.b2b_mobile_header_logo'), 'dedicated uploaded header logo must be used');
 assert.ok(!screen.includes('branding.b2b_web_logo || branding.b2b_mobile_logo'), 'square app icon must not be used for header');
 assert.ok(modules.includes('section.brandImageIds')&&modules.includes('homepageMediaUrl(imageId)'), 'brand logo source missing');
 assert.ok(modules.includes('<FlashHomeSection')&&read('lib/flash-products.ts').includes('campaigns.filter'), 'real active timed campaigns must be used');
 assert.ok(modules.includes('bestSellerProductIds.map'), 'no invented bestsellers');
 assert.ok(modules.includes('products.filter(p=>!p.marketplace)'), 'do not mix supplier marketplace IDs');
 assert.ok(screen.includes('NewArrival')||screen.includes('newArrival'), 'previous new arrivals remain');
 assert.ok(screen.includes('Toptan Ürünler'), 'previous wholesale list remains');
 assert.ok(screen.includes('Kategoriler'), 'category strip retained');
 assert.ok(screen.includes('{banners.length > 0 ? ('), 'carousel retained');
});

test('quick actions keep all four tiles, uploaded icons and scanner navigation',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const actions=modules.slice(modules.indexOf("case 'actions':"),modules.indexOf("case 'flash':"));
 assert.ok(!actions.includes('SectionHead'));
 assert.ok(modules.includes("flexWrap:'nowrap'"));
 assert.ok(actions.includes('section.actionImageIds'));
 assert.ok(actions.includes('name="chevron-forward"'));
 assert.ok(actions.includes('onOpenScanner()'));
 assert.ok(actions.includes('accessibilityHint={action.subtitle}'));

});

test('quick actions match reference: slim left icon, concise text and golden right arrow',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const actions=modules.slice(modules.indexOf("case 'actions':"),modules.indexOf("case 'flash':"));
 for(const label of ['Hızlı Sipariş','Tekrar Sipariş','Cari Hesap','Kampanyalar'])
  assert.ok(modules.includes("label:'"+label+"'"));
 for(const caption of ['Toplu ürün al','Önceki siparişini yenile','Bakiye ve limit bilgisi','Güncel fırsatları gör','Siparişi yenile','Fırsatları gör'])
  assert.ok(modules.includes(caption),caption+' must remain visible');
 assert.ok(actions.includes('style={[styles.actionTitle,{fontSize:actionTitleSize,lineHeight:Math.ceil(actionTitleSize*1.14)}]}'));
 assert.ok(actions.includes('style={[styles.actionSubtitle,{fontSize:actionSubtitleSize,lineHeight:Math.ceil(actionSubtitleSize*1.18)}]}'));
 assert.ok(actions.includes('styles.actionArrow'), 'arrow must be separate from title width');
 assert.ok(actions.includes('name="chevron-forward" size={actionChevronSize} color="#FFCD00"'));
 assert.ok(!actions.includes('styles.actionTitleRow'), 'no wasted width for extra wrapper');
 assert.ok(modules.includes("fontWeight:'700',color:'#FFFFFF'"));
 assert.ok(modules.includes("fontWeight:'400',color:'#D1D1D1'"));
 assert.ok(modules.includes("actionArrow:{flexShrink:0"));
 assert.ok(modules.includes("actionTitle:{width:'100%'"));
 assert.ok(actions.indexOf('styles.actionIconSlot')<actions.indexOf('styles.actionCopy'));
 assert.ok(actions.indexOf('styles.actionTitle')<actions.indexOf('styles.actionArrow'));
 assert.ok(actions.includes('numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}'));
 assert.ok(actions.includes('numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}'));
 assert.ok(actions.includes('actionTileWidth<110?action.compactSubtitle:action.subtitle'));
 assert.ok(modules.includes("actionSubtitle:{width:'100%'"), 'caption should use full card width');
 assert.ok(!modules.includes('paddingLeft:19'), 'caption should not be indented');
 assert.ok(actions.includes("imageId={(action.id==='new'?undefined:section.actionImageIds?.[action.id])}"));
 assert.ok(actions.includes("key={(action.id==='new'?undefined:section.actionImageIds?.[action.id])||action.id}"));
 assert.ok(modules.includes('recyclingKey={imageId}'));
 assert.ok(modules.includes('onError={()=>setFailed(true)}'));
});

test('quick actions stay in one row on every viewport with compact responsive internals',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const actions=modules.slice(modules.indexOf("case 'actions':"),modules.indexOf("case 'flash':"));
 assert.ok(modules.includes("actions:{width:'100%',alignSelf:'center'"));
 assert.ok(modules.includes("flexWrap:'nowrap'"));
 assert.ok(!modules.includes('marginHorizontal:-8'));
 assert.ok(modules.includes('const actionColumns=hasNewArrivals?5:4'));
 assert.ok(actions.includes("action.id==='new'?onOpenNewArrivals()"));
 assert.ok(modules.includes('Math.floor((actionWidth-(actionColumns-1)*4)/actionColumns)'));
 assert.ok(actions.includes('width:actionTileWidth'));
 assert.ok(modules.includes('const compactActions=actionTileWidth<148'));
 assert.ok(modules.includes('Math.round(actionTileWidth*0.22)'));
 assert.ok(modules.includes('Math.max(44,Math.min(64,Math.round(actionTileWidth/3.4)))'));
 assert.ok(actions.includes('minHeight:actionCardHeight'));
 assert.ok(actions.includes('width:actionIconSize,height:actionIconSize'));
 assert.ok(actions.includes('setActionViewport(event.nativeEvent.layout.width)'));
 assert.ok(modules.includes("actionCard:{flexDirection:'row',alignItems:'center'"));
 assert.ok(modules.includes("actionIconSlot:{alignItems:'center'"));
 assert.ok(modules.includes('actionCopy:{flex:1,minWidth:0'));
 assert.ok(actions.includes('accessibilityHint={action.subtitle}'));
});


test('reorder banner uses admin media, compact ratio, fallback and order navigation',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const reorder=modules.slice(modules.indexOf("case 'reorder':"),modules.indexOf("case 'videos':"));
 assert.ok(reorder.includes('if(!signedIn)return null'));
 assert.ok(reorder.includes('section.reorderBannerImageId'));
 assert.ok(reorder.includes("onRoute('/my-orders')"));
 assert.ok(modules.includes('aspectRatio:12'));
 assert.ok(modules.includes('showImage ? <Image'));
 assert.ok(modules.includes('onError={()=>setFailed(true)}'));
});


test('uploaded reorder banners fill available width without cropping or stretching',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const banner=modules.slice(modules.indexOf('function ReorderBanner'),modules.indexOf('export function ManagedHomeSections'));
 assert.ok(banner.includes('aspectRatio:imageRatio'));
 assert.ok(banner.includes('setImageRatio(source.width/source.height)'));
 assert.ok(banner.includes('contentFit="contain"'));
 assert.ok(modules.includes("reorder:{marginTop:10,width:'100%'"));
});


test('home reels use a compact horizontal strip with four responsive cards and real duration only',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const discover=read('app/(tabs)/discover.tsx');
 assert.match(modules,/case 'videos':[\s\S]*?<CompactReelsStrip/);
 assert.match(modules,/videoSection:\{[^}]*flexDirection:'row'/);
 assert.match(modules,/videoIntro:\{width:'31%'/);
 assert.match(modules,/\(stripWidth-3\*4\)\/4/);
 assert.match(modules,/videoCard:\{height:54/);
 assert.match(modules,/duration_seconds\?\?loadedDuration/);
 assert.match(modules,/\?reelId=/);
 assert.match(discover,/data=\{orderedReels\}/);
});


test('home brands preserve admin pins even without matching stock, deduplicate and render six compact logo tiles',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const brands=modules.slice(modules.indexOf('function CompactBrandStrip'),modules.indexOf('export function ManagedHomeSections'));
 assert.match(brands,/section\.brands\.length\?section\.brands:brandOptions/);
 assert.match(brands,/seen\.has\(key\)/);
 assert.match(brands,/\(viewport-5\*4\)\/6/);
 assert.match(brands,/Tüm Markalar/);
 assert.match(brands,/onPress=\{\(\)=>onBrand\(brand\)\}/);
 assert.match(modules,/brandTile:\{height:28/);
 assert.match(modules,/brandImage:\{width:'100%',height:'100%'\}/);
 assert.match(modules,/contentFit="contain"/);
 assert.doesNotMatch(brands,/available\.has/);
});


test('flash section uses a compact header, live campaign data and admin artwork',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const flash=read('components/home/FlashHomeSection.tsx');
 assert.match(modules,/imageId=\{section.flashBannerImageId\}/);
 assert.match(modules,/\['flash','special'\]/);
 assert.match(flash,/activeFlashGroups\(campaigns,products,now\)/);
 assert.match(flash,/homepageMediaUrl\(imageId\)/);
 assert.match(flash,/onRoute\('\/flash-products'\)/);
 assert.match(flash,/setInterval\(tick,1000\)/);
 assert.match(flash,/<CompactProductCard[\s\S]*?signedIn=\{signedIn\} onLogin/);
 assert.match(read('components/products/CompactProductCard.tsx'),/!signedIn \? <Text style=\{styles.priceNote\}/);
});


test('flash header artwork fills its left slot at the intrinsic ratio and the strip uses the shared product card',()=>{
 const flash=read('components/home/FlashHomeSection.tsx');
 assert.match(flash,/artwork:\{width:'100%',alignSelf:'stretch'\}/);
 assert.match(flash,/aspectRatio:artworkRatio/);
 assert.match(flash,/setArtworkRatio\(source.width\/source.height\)/);
 assert.match(flash,/contentFit="contain"/);
 assert.match(flash,/contentPosition="left"/);
 assert.match(flash,/header:\{[^}]*minHeight:46/);
 assert.match(flash,/<CompactProductCard/);
 assert.match(flash,/stripProductWidth\(viewport/);
});


test('quick action artwork uses admin media and larger contained icon',()=>{
 const modules=read('components/home/ManagedHomeSections.tsx');
 const api=read('lib/api.ts');
 const icon=modules.slice(modules.indexOf('function QuickActionIcon'),modules.indexOf('function ReorderBanner'));
 assert.ok(icon.includes('homepageMediaUrl(imageId)'));
 assert.ok(icon.includes('contentFit="contain"'));
 assert.ok(icon.includes('priority="high"'));
 assert.ok(icon.includes('size={size}'));
 assert.ok(icon.includes('width:size,height:size'));
 assert.ok(modules.includes("imageId={(action.id==='new'?undefined:section.actionImageIds?.[action.id])}"));
 assert.ok(api.includes('ADMIN_CONTENT_URL}/api/public/homepage/media/'));
});


test('bottom navigation keeps six visible tabs and animates focus with native crossfade and reduced motion support',()=>{
 const bar=read('components/navigation/TabBar.tsx');
 const layout=read('app/(tabs)/_layout.tsx');
 for(const name of ['index','menu','discover','shortages','orders','profile'])assert.ok(layout.includes('name="'+name+'"'));
 assert.ok(layout.includes("animation: reduceMotion ? 'none' : 'fade'"));
 assert.ok(layout.includes('AccessibilityInfo.isReduceMotionEnabled()'));
 assert.ok(bar.includes('duration: 220'));
 assert.ok(bar.includes('useNativeDriver: true'));
 assert.ok(bar.includes('opacity: inactiveOpacity'));
 assert.ok(bar.includes('opacity: focus'));
 assert.ok(bar.includes('if (reduceMotion)'));
 assert.ok(bar.includes('event.defaultPrevented'));
});
