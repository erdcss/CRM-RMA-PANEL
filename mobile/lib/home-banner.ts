import type {HomeBanner} from './api';

export const BANNER_PAGES=[
  '/(tabs)','/(tabs)/products','/(tabs)/discover','/(tabs)/menu',
  '/ledger','/notifications',
] as const;

export type BannerDestination=
  | {kind:'product';id:string}
  | {kind:'category';category:string}
  | {kind:'subcategory';category:string;subcategoryId:string}
  | {kind:'page';path:string}
  | {kind:'url';url:string}
  | null;

/** A visible banner is interactive only with a validated target. */
export function bannerDestination(banner:HomeBanner):BannerDestination {
  if(banner.linkType==='category'||banner.linkType==='subcategory'){
    const category=typeof banner.category==='string'?banner.category.trim():'';
    if(!category||category.length>80||/[\x00-\x1f\x7f]/.test(category)||category==='.'||category==='..')return null;
    if(banner.linkType==='category')return {kind:'category',category};
    const id=banner.subcategoryId||'';
    return /^[a-f0-9]{24}$/i.test(id)?{kind:'subcategory',category,subcategoryId:id.toLowerCase()}:null;
  }
  if(banner.linkType==='product'){
    const raw=banner.productId;
    const id=typeof raw==='string'?raw.trim():typeof raw==='number'&&Number.isSafeInteger(raw)&&raw>0?String(raw):'';
    return /^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(id)&&!/^0+$/.test(id)&&!id.startsWith('mp-')?{kind:'product',id}:null;
  }
  if(banner.linkType==='page'&&
    (BANNER_PAGES as readonly string[]).includes(banner.pagePath||'')){
    return {kind:'page',path:banner.pagePath!};
  }
  if(banner.linkType==='url'){
    try{
      const url=new URL(banner.externalUrl||'');
      if(url.protocol==='https:'&&!url.username&&!url.password&&
         url.hostname&&!/^localhost$/i.test(url.hostname)&&
         !/^(?:127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(url.hostname)){
        return {kind:'url',url:url.toString()};
      }
    }catch{/* not a URL */}
  }
  return null;
}

// Match the admin mobile artwork 1200 × 900 (4:3).
export function bannerDisplayHeight(width:number):number{
  if(!Number.isFinite(width)||width<=0)return 0;
  return width*3/4;
}

export function mobileBannerImageId(banner:HomeBanner):string {
 return [banner.mobileImageId,banner.imageId].find(id=>typeof id==="string"&&/^[a-f0-9]{32}$/i.test(id))||"";
}
