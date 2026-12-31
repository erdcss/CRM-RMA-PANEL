import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft, Boxes, Package, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { B2BHeader } from "@/components/b2b-header";
import { B2BFooter, B2BDesktopAppBanners } from "@/components/b2b-footer";
import { B2BProductRail } from "@/components/b2b-product-rail";
import { B2BCategoryTiles } from "@/components/b2b-category-tiles";
import { b2bCategoryArtwork } from "@/lib/b2b-category-artwork";
import { loadB2BHomepageCategories, b2bCategoryImage, b2bCategoryHref, b2bSubcategoryHref, findB2BCategoryCard, matchesB2BCategory, matchesB2BSubcategory } from "@/lib/b2b-categories";
import { loadApprovedSupplierProducts, type UnifiedB2BProduct } from "@/lib/b2b-marketplace-products";
import { trackSearch } from "@/lib/analytics";

type SessionUser={id?:number;role?:string;isActive?:boolean};

function useB2BCategoryData(){
  const {data:homepage={categories:[]}}=useQuery({
    queryKey:["/api/public/homepage"],queryFn:loadB2BHomepageCategories,staleTime:15000
  });
  const {data:session,isPending:sessionPending,isError:sessionError}=useQuery<SessionUser|null>({
    queryKey:["/api/auth/me"],queryFn:async()=>{
      const response=await fetch("/api/auth/me",{credentials:"include"});
      return response.ok ? response.json() : null;
    },staleTime:15000,retry:false
  });
  const loggedIn=session?.role==="b2b_customer"&&session?.isActive===true;
  const {data:ownProducts=[],isPending:ownPending,isError:ownError}=useQuery<UnifiedB2BProduct[]>({
    queryKey:["/api/b2b/products",loggedIn?session?.id:"guest"],
    queryFn:async()=>{
      const response=await fetch("/api/b2b/products?compact=1",{credentials:"include"});
      if(!response.ok)throw new Error("Ürün kataloğu alınamadı");
      const data=await response.json();
      return Array.isArray(data)?data:[];
    },enabled:session!==undefined,staleTime:30000
  });
  const {data:supplierProducts=[],isPending:supplierPending,isError:supplierError}=useQuery<UnifiedB2BProduct[]>({
    queryKey:["/api/marketplace/products",loggedIn?"member":"guest"],
    queryFn:loadApprovedSupplierProducts,enabled:session!==undefined,staleTime:30000
  });
  const products=useMemo(()=>[...supplierProducts,...ownProducts],[supplierProducts,ownProducts]);
  // Product queries wait for the session answer; until then the catalog is unknown, not empty.
  const isLoading=sessionPending||(session!==undefined&&(ownPending||supplierPending));
  const hasLoadError=(session===undefined&&sessionError)||(ownError&&products.length===0);
  return {homepage,loggedIn,products,isLoading,hasLoadError};
}

function useResetCategoryScroll(category:string){
  // Before paint, so the next category never flashes at the old scroll position.
  useLayoutEffect(()=>{
    const scrollContainer=document.querySelector<HTMLElement>(".b2b-site");
    if(scrollContainer)scrollContainer.scrollTop=0;
    else window.scrollTo(0,0);
  },[category]);
}

export function B2BCategoriesDirectory(){
  const {homepage}=useB2BCategoryData();
  useResetCategoryScroll("all-categories");
  return <div className="min-h-screen bg-[#f6f7f9] text-slate-950">
    <B2BHeader/>
    <main className="mx-auto max-w-6xl px-4 py-6 sm:py-10">
      <Link href="/" className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4"/> Ana Sayfa
      </Link>
      <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Kategoriler</h1>
      <p className="mb-6 mt-2 text-sm text-slate-500">Ürün grubunu seçerek o kategoriye ait ürünleri görüntüleyin.</p>
      {homepage.categories.length ? <><p className="mb-2 text-xs font-semibold text-amber-800 sm:hidden">Kategorileri görmek için sağa kaydırın →</p><B2BCategoryTiles homepage={homepage} allHref="/#urunler"/></>
      : <div className="rounded-2xl border bg-white p-8 text-center text-slate-500">Kategoriler hazırlanıyor veya henüz tanımlanmamış.</div>}
    </main>
    <B2BDesktopAppBanners/>
    <B2BFooter/>
  </div>;
}

export default function B2BCategoryPage({ category: rawCategory, subcategoryId }: { category: string; subcategoryId?: string }) {
  const category=useMemo(()=>{
    try{return decodeURIComponent(rawCategory).trim();}
    catch{return rawCategory.trim();}
  },[rawCategory]);
  const {homepage,loggedIn,products,isLoading,hasLoadError}=useB2BCategoryData();
  // This page stays mounted between categories, so the search text belongs to one of them.
  const pageKey=category+"\n"+(subcategoryId||"");
  const [searchState,setSearchState]=useState({key:pageKey,value:""});
  const search=searchState.key===pageKey?searchState.value:"";
  const setSearch=(value:string)=>setSearchState({key:pageKey,value});
  useEffect(()=>setSearchState({key:pageKey,value:""}),[pageKey]);
  const queryClient=useQueryClient();
  // Refresh stock and prices in the background when they are older than their stale time.
  useEffect(()=>{
    void queryClient.refetchQueries({predicate:query=>["/api/b2b/products","/api/marketplace/products","/api/public/homepage"].includes(String(query.queryKey[0])),type:"active",stale:true},{cancelRefetch:false});
  },[pageKey,queryClient]);
  const card=useMemo(()=>findB2BCategoryCard(homepage,category),[homepage,category]);
  const subcategory=useMemo(()=>card?.subcategories?.find(item=>item.id===subcategoryId),[card,subcategoryId]);
  const isSubcategory=Boolean(subcategoryId);
  const themedPicture=isSubcategory ? null : b2bCategoryArtwork(category, card?.imageId);
  const picture=themedPicture || b2bCategoryImage(subcategory?.imageId || card?.imageId);
  const desktopBanner=b2bCategoryImage(subcategory?.bannerImageId)||b2bCategoryImage(subcategory?.mobileBannerImageId);
  const mobileBanner=b2bCategoryImage(subcategory?.mobileBannerImageId)||desktopBanner;
  const label=card?.label||category;
  const displayName=subcategory?.name||label;
  useResetCategoryScroll(category + (subcategoryId || ""));
  const subcategoryRailRef=useRef<HTMLDivElement|null>(null);
  useEffect(()=>{
    if(isSubcategory || !card?.subcategories?.length)return;
    const rail=subcategoryRailRef.current;
    if(!rail)return;
    if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    let paused=false,visible=typeof IntersectionObserver==="undefined",pausedUntil=0;
    const pause=()=>{paused=true};
    // Leave a finger swipe alone for a while instead of fighting its momentum.
    const resume=(event:Event)=>{paused=false;if(event.type!=="mouseleave")pausedUntil=Date.now()+8000;};
    const observer=visible?null:new IntersectionObserver(entries=>{visible=entries[entries.length-1].isIntersecting;});
    observer?.observe(rail);
    rail.addEventListener("mouseenter",pause);
    rail.addEventListener("mouseleave",resume);
    rail.addEventListener("touchstart",pause,{passive:true});
    rail.addEventListener("touchend",resume,{passive:true});
    rail.addEventListener("touchcancel",resume,{passive:true});
    const timer=window.setInterval(()=>{
      if(paused || !visible || document.hidden || Date.now()<pausedUntil || rail.scrollWidth<=rail.clientWidth)return;
      const cardWidth=rail.querySelector<HTMLElement>("a")?.getBoundingClientRect().width||250;
      const maxScroll=rail.scrollWidth-rail.clientWidth;
      if(rail.scrollLeft>=maxScroll-4)rail.scrollTo({left:0,behavior:"smooth"});
      else rail.scrollBy({left:cardWidth+12,behavior:"smooth"});
    },3500);
    return()=>{
      window.clearInterval(timer);
      observer?.disconnect();
      rail.removeEventListener("touchcancel",resume);
      rail.removeEventListener("mouseenter",pause);
      rail.removeEventListener("mouseleave",resume);
      rail.removeEventListener("touchstart",pause);
      rail.removeEventListener("touchend",resume);
    };
  },[isSubcategory,category,card?.subcategories?.length]);
  useEffect(()=>{
    const clean=search.trim();
    if(clean.length<2)return;
    const timer=window.setTimeout(()=>void trackSearch(clean),700);
    return()=>window.clearTimeout(timer);
  },[search]);
  const filtered=useMemo(()=>{
    const term=search.trim().toLocaleLowerCase("tr-TR");
    return products.filter(product=>{
      if(isSubcategory ? !subcategory || !matchesB2BSubcategory(product,subcategory,category) : !matchesB2BCategory(product,category,card))return false;
      return !term||[product.name,product.sku,product.category,product.collection_name,product.brand,product.seller_name]
        .filter(Boolean).some(value=>String(value).toLocaleLowerCase("tr-TR").includes(term));
    });
  },[products,category,card,subcategory,isSubcategory,search]);

  const subcategoryCounts=useMemo(()=>new Map((isSubcategory?[]:card?.subcategories||[]).map(item=>
    [item.id,products.reduce((count,product)=>count+(matchesB2BSubcategory(product,item,category)?1:0),0)])),[products,card,category,isSubcategory]);

  return <div className="min-h-screen bg-[#f6f7f9] text-slate-950">
    <B2BHeader/>
    <main className="mx-auto max-w-6xl px-4 py-6 sm:py-10">
      <nav aria-label="Gezinme yolu" className="mb-5 flex flex-wrap items-center gap-2 text-sm">
        <Link href="/" className="text-slate-500 hover:text-slate-900">Ana Sayfa</Link>
        <span className="text-slate-400">/</span>
        <Link href="/kategoriler" className="text-slate-500 hover:text-slate-900">Kategoriler</Link>
        <span className="text-slate-400">/</span>
        {isSubcategory ? <>
          <Link href={b2bCategoryHref(category)} className="text-slate-500 hover:text-slate-900">{label}</Link>
          <span className="text-slate-400">/</span>
        </> : null}
        <span className="font-bold text-slate-900">{displayName}</span>
      </nav>
      {desktopBanner&&<picture className="mb-4 block w-full overflow-hidden rounded-md"><source media="(max-width: 767px)" srcSet={mobileBanner||undefined}/><img src={desktopBanner} alt={displayName+" kategori bannerı"} className="block h-auto w-full object-contain" fetchPriority="high"/></picture>}
      {isSubcategory?<h1 id="category-title" className="sr-only">{displayName}</h1>:<>
      <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="category-title">
        <div className="flex items-center gap-4 p-4 sm:gap-6 sm:p-6">
          <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-slate-100 sm:h-36 sm:w-36">
            {picture?<img src={picture} alt="" className={themedPicture ? "h-full w-full object-cover" : "h-full w-full object-contain p-2"}/>
            :<Boxes className="h-12 w-12 text-slate-300" aria-hidden="true"/>}
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Çalışkan B2B · {isSubcategory ? "Alt Kategori" : "Kategori"}</span>
            <h1 id="category-title" className="mt-1 break-words text-2xl font-black capitalize leading-tight sm:text-3xl">{displayName}</h1>
            <p className="mt-2 text-sm text-slate-500">{isLoading?"Ürünler yükleniyor…":filtered.length+" ürün"}</p>
          </div>
        </div>
      </section>
      </>}

      <label className="relative mb-5 block" aria-label="Bu kategoride ürün ara">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"/>
        <Input value={search} onChange={event=>setSearch(event.target.value)}
          className="h-12 rounded-xl bg-white pl-12" placeholder={displayName+" kategorisinde ürün ara"}/>
      </label>
      {!isSubcategory && Boolean(card?.subcategories?.length) && <section className="mb-7" aria-labelledby="subcategory-heading">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="subcategory-heading" className="text-xl font-black">Alt Kategoriler</h2>
          <span className="text-sm text-slate-500">{card?.subcategories?.length} alt kategori</span>
        </div>
        <div key={category} ref={subcategoryRailRef} className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0">
          {(card?.subcategories || []).map(item => {
            const image=b2bCategoryImage(item.imageId);
            const count=subcategoryCounts.get(item.id)||0;
            return <Link key={item.id} href={b2bSubcategoryHref(category,item.id)}
              className="group flex h-[104px] w-[250px] min-w-[250px] shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:w-[270px] sm:min-w-[270px]">
              <div className="flex h-full w-[104px] shrink-0 items-center justify-center overflow-hidden bg-slate-50 p-1">
                {image ? <img src={image} alt="" loading="lazy" className="block h-full w-full object-contain transition-transform group-hover:scale-105"/>
                  : <Boxes className="h-10 w-10 text-slate-300" aria-hidden="true"/>}
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-center p-3">
                <h3 className="line-clamp-2 text-sm font-bold leading-tight text-slate-900">{item.name}</h3>
                <p className="mt-1 text-xs text-slate-500">{isLoading ? "Yükleniyor…" : count + " ürün"}</p>
              </div>
            </Link>;
          })}
        </div>
      </section>}
      <div className="mb-4 flex items-end justify-between gap-3">
        <h2 className="text-xl font-black">{isSubcategory ? "Alt Kategori Ürünleri" : "Kategori Ürünleri"}</h2>
        {!isLoading?<span className="text-sm text-slate-500">{filtered.length} ürün</span>:null}
      </div>
      {isLoading?<div className="rounded-2xl border bg-white p-10 text-center text-slate-500">Ürünler yükleniyor…</div>
      :hasLoadError?<div role="alert" className="rounded-2xl border bg-white p-10 text-center text-slate-600">Ürünler şu anda alınamıyor. Sayfayı yenileyerek tekrar deneyin.</div>
      :filtered.length===0?<div className="rounded-2xl border bg-white p-10 text-center">
        <Package className="mx-auto h-12 w-12 text-slate-300"/>
        <h3 className="mt-3 font-bold">{isSubcategory && !subcategory ? "Alt kategori bulunamadı" : "Bu kategoride ürün bulunamadı"}</h3>
        <p className="mt-1 text-sm text-slate-500">Başka bir kategori seçebilir veya aramayı temizleyebilirsiniz.</p>
        <Link href="/kategoriler" className="mt-4 inline-flex rounded-xl bg-slate-950 px-4 py-3 text-sm font-bold text-white">Diğer Kategoriler</Link>
      </div>
      :<div>
        <B2BProductRail key={pageKey} quickOrder products={filtered} loggedIn={loggedIn} title={displayName+" kategorisindeki ürünler"}/>
      </div>}
      <Link href={isSubcategory ? b2bCategoryHref(category) : "/kategoriler"} className="mt-8 inline-flex items-center gap-2 text-sm font-bold text-amber-900 hover:underline">
        <ArrowLeft className="h-4 w-4"/> {isSubcategory ? label + " kategorisine dön" : "Tüm kategorilere dön"}
      </Link>
    </main>
    <B2BDesktopAppBanners/>
    <B2BFooter/>
  </div>;
}
