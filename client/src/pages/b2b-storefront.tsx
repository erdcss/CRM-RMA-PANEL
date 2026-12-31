import { useMemo, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useEffect } from "react";
import { flushSync } from "react-dom";
import { Search, Package, BadgeCheck, Store, X, Truck, Boxes, ShieldCheck, Headphones, Laptop, Wrench, Zap, CookingPot, Shirt, ToyBrick, ChevronRight, Heater } from "lucide-react";
import { CezveIcon, DryingRackIcon, OvenIcon, TeaMakerIcon, VacuumIcon } from "@/components/b2b-category-icons";
import { B2BHeader } from "@/components/b2b-header";
import { B2BFooter, B2BDesktopAppBanners } from "@/components/b2b-footer";
import { B2BProductRail } from "@/components/b2b-product-rail";
import { B2BSearchPanel, B2BSearchTrigger } from "@/components/b2b-search-panel";
import { searchB2BProducts } from "@/lib/b2b-product-search";
import { loadApprovedSupplierProducts, type UnifiedB2BProduct } from "@/lib/b2b-marketplace-products";
import { loadB2BHomepageCategories, b2bCategoryImage, b2bCategoryHref, b2bSubcategoryHref, type HomeBanner, type B2BHomepageCategories } from "@/lib/b2b-categories";
import { B2BCategoryTiles } from "@/components/b2b-category-tiles";
import { b2bCategoryArtwork, b2bFeaturedCategoryCard } from "@/lib/b2b-category-artwork";
import { homepageCategorySections, availableProductsFirst, splitHomepageProducts, nextHomepageArrivalExpiry } from "@/lib/b2b-homepage-products";
import {B2BRoundCampaignButton,campaignIsVisible} from "@/components/b2b-round-campaign-button";
import { B2BDesktopHero, useDesktopHero } from "@/components/b2b-desktop-hero";
import { B2BScrollRail } from "@/components/b2b-scroll-rail";
import { B2BTimedOffer } from "@/components/b2b-timed-offer";
import { bootFetch } from "@/lib/b2b-boot";

type SessionUser = {
  id?: number;
  role?: string;
  isActive?: boolean;
};

type TimedCampaign = { id: string; title: string; starts_at: string; ends_at: string; product_ids: string[] };
async function loadTimedCampaigns(): Promise<TimedCampaign[]> {
  const response=await fetch("/api/public/timed-campaigns",{credentials:"include",cache:"no-store"});
  if(!response.ok) return [];
  const result: unknown = await response.json();
  return Array.isArray(result) ? result as TimedCampaign[] : [];
}

type VerifiedStore = {id:number;slug:string;company_name:string;followers:number;product_count?:number;description?:string;content?:{logoUrl?:string;bannerUrl?:string;tagline?:string}};

async function loadSession(): Promise<SessionUser | null> {
  const response = await bootFetch("/api/auth/me");
  if (!response.ok) return null;
  return response.json();
}

async function loadProducts(): Promise<UnifiedB2BProduct[]> {
  const response = await bootFetch("/api/b2b/products?compact=1");
  if (!response.ok) throw new Error("Toptan ürünler yüklenemedi");
  const result: unknown = await response.json();
  if (!Array.isArray(result)) throw new Error("Toptan ürün yanıtı geçersiz");
  return result as UnifiedB2BProduct[];
}

async function loadVerifiedStores(): Promise<VerifiedStore[]> {
  const response = await fetch("/api/marketplace/stores", { credentials: "include" });
  if (!response.ok) throw new Error("Mağazalar yüklenemedi");
  const result: VerifiedStore[] = await response.json();
  return Array.isArray(result) ? result : [];
}

/** A supplier store is featured on the homepage once it has this many live products. */
const MIN_FEATURED_STORE_PRODUCTS = 5;

export default function B2BStorefront() {
  // "query" is the search shown on the page; typing happens in the search window.
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const openSearch = () => {
    // iOS only shows the keyboard when focus happens inside the tap itself.
    flushSync(() => setSearchOpen(true));
    searchInputRef.current?.focus();
  };
  const [catalogNow, setCatalogNow] = useState(() => Date.now());
  const { data: session, isPending: sessionPending, isError: sessionError } = useQuery({
    queryKey: ["/api/auth/me"],
    queryFn: loadSession,
    retry: false,
    staleTime: 15_000,
  });
  const loggedIn =
    session?.role === "b2b_customer" &&
    session?.isActive === true;

  const { data: ownProducts = [], isPending: ownPending, isError: ownError } = useQuery({
    queryKey: ["/api/b2b/products", loggedIn ? session?.id : "guest"],
    queryFn: loadProducts,
    enabled: session !== undefined,
    staleTime: 30_000,
  });
  const { data: supplierProducts = [], isPending: suppliersPending, isError: suppliersError } = useQuery({
    queryKey: ["/api/marketplace/products", loggedIn ? "member" : "guest"],
    queryFn: loadApprovedSupplierProducts,
    enabled: session !== undefined,
    staleTime: 30_000,
  });
  const { data: verifiedStores = [] } = useQuery({
    queryKey: ["/api/marketplace/stores"],
    queryFn: loadVerifiedStores,
    staleTime: 30_000,
  });
  const featuredStores = verifiedStores.filter(shop => Number(shop.product_count) >= MIN_FEATURED_STORE_PRODUCTS);
  const products = useMemo(() => [...supplierProducts, ...ownProducts], [supplierProducts, ownProducts]);
  const { data: timedCampaigns = [] } = useQuery({
    queryKey:["/api/public/timed-campaigns"],
    queryFn:loadTimedCampaigns,
    refetchInterval:30_000,
    staleTime:10_000,
  });
  // Disabled product queries are pending, but not fetching, until the session check settles.
  const isLoading = sessionPending || (session !== undefined && (ownPending || suppliersPending));
  const catalogFailed = (session === undefined && sessionError) || ownError || suppliersError;
  // Move newly-added products to wholesale exactly after their 24-hour window,
  // even while the homepage remains open.
  useEffect(() => {
    const deadline = nextHomepageArrivalExpiry(products, catalogNow);
    if (deadline === null) return;
    const timer = window.setTimeout(
      () => setCatalogNow(Date.now()),
      Math.max(1, deadline - Date.now() + 1),
    );
    return () => window.clearTimeout(timer);
  }, [products, catalogNow]);
  useEffect(() => {
    const recheck = () => { if (!document.hidden) setCatalogNow(Date.now()); };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, []);

  const { data: homepage = { categories: [] } } = useQuery<B2BHomepageCategories>({
    queryKey: ["/api/public/homepage"],
    queryFn: loadB2BHomepageCategories,
    staleTime: 15_000,
  });

  const hero = useDesktopHero(bannerHref);

  const isSearching = query.trim().length > 0;
  const filtered = useMemo(() => searchB2BProducts(products, query), [products, query]);

  const { newArrivals } = useMemo(
    () => splitHomepageProducts(filtered, catalogNow),
    [filtered, catalogNow],
  );
  // New arrivals are showcased separately but still belong to the full catalog.
  const catalogProducts = useMemo(() => availableProductsFirst(filtered), [filtered]);
  const categorySections = useMemo(() => homepageCategorySections(products), [products]);

  return (
    <div className="min-h-screen w-full min-w-0 max-w-full bg-[#f6f7f9] text-slate-950">
      <B2BHeader
        backdrop={hero.backdrop}
        middle={<B2BSearchTrigger query={query} onOpen={openSearch} onClear={() => setQuery("")} />}
      />
      <B2BSearchPanel
        open={searchOpen}
        products={products}
        isLoading={isLoading}
        loggedIn={loggedIn}
        customerId={loggedIn ? session?.id ?? null : null}
        initialQuery={query}
        inputRef={searchInputRef}
        onClose={() => setSearchOpen(false)}
        onShowAll={value => {
          setQuery(value);
          setSearchOpen(false);
          document.querySelector<HTMLElement>(".b2b-site")?.scrollTo({ top: 0 });
        }}
      />

      {!isSearching && <>
      {hero.visible ? <B2BDesktopHero hero={hero} paused={searchOpen} showFlash={campaignIsVisible(homepage.roundBottomBanner)} /> : null}
      {homepage.categories.length > 0 ? (
        <section className="mx-auto w-full min-w-0 max-w-6xl px-4 pb-3 pt-3 sm:pb-4 sm:pt-4" aria-labelledby="homepage-categories-title">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 id="homepage-categories-title" className="text-sm font-black sm:text-base">Kategoriler</h2>
            <Link href="/kategoriler" className="shrink-0 text-xs font-bold text-amber-800 hover:underline">Tüm kategoriler</Link>
          </div>
          <B2BCategoryTiles homepage={homepage} horizontal />
        </section>
      ) : null}

      <HomepageBanners homepage={homepage}/>
      <HomepageBenefits />
      <WebFeaturedCategories />
      </>}

      <main className={`mx-auto w-full min-w-0 max-w-6xl px-4 ${isSearching ? "py-4 sm:py-6" : "py-5 sm:py-6"}`}>
        {isSearching ? (
          <section aria-labelledby="search-results-title" className="min-w-0">
            <div className="mb-4 flex min-w-0 items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 shadow-sm sm:p-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-amber-700">Çalışkan B2B · Ürün arama</p>
                <h1 id="search-results-title" className="mt-1 break-words text-lg font-black text-slate-950 sm:text-xl">Arama Sonuçları</h1>
                <p role="status" className="mt-1 break-words text-xs text-slate-600">{isLoading ? "Ürünler aranıyor…" : catalogFailed && catalogProducts.length === 0 ? "Ürünler yüklenemedi" : `${catalogProducts.length} ürün bulundu`} · “{query.trim()}”</p>
              </div>
              <button type="button" onClick={() => setQuery("")} className="shrink-0 rounded-lg bg-[#ffcc00] px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-950">Temizle</button>
            </div>
            {isLoading ? <div className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500" role="status">Ürünler yükleniyor…</div> : catalogProducts.length ? (
              <B2BProductRail products={catalogProducts} loggedIn={loggedIn} title="Arama Sonuçları" />
            ) : catalogFailed ? (
              <div className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500" role="status">Arama sonuçları yüklenemedi. Lütfen tekrar deneyin.</div>
            ) : (
              <div className="rounded-2xl border border-amber-200 bg-white p-8 text-center">
                <Search className="mx-auto h-10 w-10 text-amber-500" aria-hidden="true"/>
                <h2 className="mt-3 font-bold text-slate-950">Aramanızla eşleşen ürün bulunamadı</h2>
                <p className="mt-1 text-sm text-slate-500">Farklı bir ürün adı veya stok kodu deneyin.</p>
                <button type="button" onClick={() => setQuery("")} className="mt-4 rounded-xl bg-[#ffcc00] px-4 py-2 text-sm font-bold text-slate-950">Tüm ürünleri keşfet</button>
              </div>
            )}
          </section>
        ) : <>

        {timedCampaigns.map(campaign=>{
          const end=Date.parse(campaign.ends_at);
          if(!Number.isFinite(end)||end<=catalogNow)return null;
          const ids=new Set(campaign.product_ids.map(String));
          const offers=ownProducts.filter(item=>ids.has(String(item.id))&&item.timed_campaign_id===campaign.id);
          if(!offers.length)return null;
          return <section key={campaign.id} className="mb-9 rounded-2xl border border-amber-300/70 bg-gradient-to-b from-amber-50 to-white p-3 shadow-sm sm:p-5" aria-label={campaign.title}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-[11px] font-black uppercase tracking-widest text-amber-700">Sadece sınırlı süre</p>
                <h2 className="mt-1 text-xl font-black text-slate-950 sm:text-2xl">{campaign.title}</h2>
                <p className="mt-1 text-xs text-slate-500">Süre dolduğunda indirim otomatik biter{loggedIn ? " · Stok koli bazında canlı gösterilir" : ""}</p>
              </div>
              <B2BTimedOffer endAt={campaign.ends_at} title="Kalan süre" stock={loggedIn ? offers.reduce((total,p)=>total+Math.floor(Math.max(0,Number(p.stock)||0)/Math.max(1,Number(p.units_per_box)||1)),0) : null} unitsPerBox={1}/>
            </div>
            <B2BProductRail products={offers} loggedIn={loggedIn} title={campaign.title} autoScroll/>
          </section>;
        })}




        <section className="mb-9 scroll-mt-24" id="yeni-gelenler" aria-labelledby="new-arrivals-title">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="mb-1.5 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true"/>
                <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">Son 24 saat</span>
              </div>
              <h2 id="new-arrivals-title" className="text-xl font-bold">Yeni Gelen Ürünler</h2>
              <p className="mt-1 text-sm text-slate-500">Kataloğumuza son 24 saatte eklenen ürünler</p>
            </div>
            {!isLoading && newArrivals.length > 0 ? (
              <span className="text-sm text-slate-500">{newArrivals.length} yeni ürün</span>
            ) : null}
          </div>
          {isLoading ? (
            <div className="rounded-2xl border bg-white p-6 text-center text-sm text-slate-500" role="status">Yeni gelen ürünler yükleniyor…</div>
          ) : newArrivals.length > 0 ? (
            <B2BProductRail products={newArrivals} loggedIn={loggedIn} title="Yeni Gelen Ürünler" autoScroll />
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-500">
              {catalogFailed ? "Yeni gelen ürünler yüklenemedi. Lütfen tekrar deneyin." : "Son 24 saatte eklenen yeni ürün bulunmuyor."}
            </div>
          )}
        </section>

        {featuredStores.length > 0 ? (
          <section className="mb-9" aria-label="Onaylı tedarikçi mağazaları">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="text-xl font-bold">Onaylı Tedarikçi Mağazaları</h2><p className="mt-1 text-sm text-slate-500">Tüm mağazaları Çalışkan B2B üzerinden görüntüleyin.</p></div>
              <Link href="/magazalar" className="text-sm font-bold text-amber-800 hover:underline">Tüm mağazalar →</Link>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {featuredStores.slice(0, 4).map(shop => (
                <Link key={shop.id} href={"/magaza/" + encodeURIComponent(shop.slug)} className="group min-w-0 overflow-hidden rounded-2xl border bg-white transition hover:border-amber-300 hover:shadow-md">
                  <div className="relative aspect-[3/1] bg-[#FFCD00]">
                    {shop.content?.bannerUrl ? <img src={shop.content.bannerUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover"/> : null}
                    <span className="absolute -bottom-5 left-3 flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border-2 border-white bg-white text-amber-700 shadow">
                      {shop.content?.logoUrl ? <img src={shop.content.logoUrl} alt={shop.company_name + " logosu"} loading="lazy" decoding="async" className="h-full w-full object-contain"/> : <Store className="h-6 w-6"/>}
                    </span>
                  </div>
                  <div className="px-3 pb-4 pt-8">
                    <p className="flex items-center gap-1 truncate text-sm font-extrabold">{shop.company_name}<BadgeCheck className="h-4 w-4 shrink-0 text-green-600"/></p>
                    <p className="mt-1 text-xs text-slate-500">{shop.followers || 0} takipçi</p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        <div id="urunler" className="mb-5 flex scroll-mt-24 items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Toptan Ürünler</h2>
            <p className="mt-1 text-sm text-slate-500">Çalışkan B2B ve onaylı tedarikçilerin tüm ürünleri · Yeni gelenler dahil</p>
          </div>
          {!isLoading && catalogProducts.length > 0 ? (
            <div className="text-sm text-slate-500">{catalogProducts.length} ürün</div>
          ) : null}
        </div>

        {isLoading ? (
          <div className="rounded-2xl border bg-white p-10 text-center text-slate-500" role="status">Ürünler yükleniyor…</div>
        ) : catalogFailed && catalogProducts.length === 0 ? (
          <div className="rounded-2xl border bg-white p-10 text-center text-slate-500" role="status">Toptan ürünler yüklenemedi. Lütfen tekrar deneyin.</div>
        ) : catalogProducts.length === 0 ? (
          <div className="rounded-2xl border bg-white p-10 text-center">
            <Package className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 font-semibold">Toptan ürün bulunamadı</h3>
            <p className="mt-1 text-sm text-slate-500">{query.trim() ? "Aramanızla eşleşen ürün bulunmuyor." : "Henüz listelenecek ürün bulunmuyor."}</p>
          </div>
        ) : (
          <div>
            <B2BProductRail products={catalogProducts} loggedIn={loggedIn} title="Toptan Ürünler" autoScroll />
          </div>
        )}

        {!isLoading && categorySections.map(section => (
          <section key={section.key} className="mt-9 min-w-0 [contain-intrinsic-size:auto_430px] [content-visibility:auto]" aria-label={section.name + " kategorisi"}>
            <div className="mb-4 flex min-w-0 items-end justify-between gap-4">
              <div className="min-w-0">
                <h2 className="break-words text-xl font-bold">{section.name}</h2>
                <p className="mt-1 text-sm text-slate-500">{section.products.length} ürün</p>
              </div>
              <Link href={b2bCategoryHref(section.name)} aria-label={section.name + " kategorisindeki tüm ürünler"} className="shrink-0 text-sm font-bold text-amber-800 hover:underline">Tümünü gör →</Link>
            </div>
            <B2BProductRail products={section.products} loggedIn={loggedIn} title={section.name + " ürünleri"} autoScroll />
          </section>
        ))}
        </>}
      </main>
      {!isSearching && <B2BRoundCampaignButton config={homepage.roundBottomBanner}/>}
      <B2BDesktopAppBanners />
      <B2BFooter />
    </div>
  );
}

function WebFeaturedCategories(){
  const {data}=useQuery<{categories:string[]}>({
    queryKey:["/api/public/web-featured-categories"],
    queryFn:async()=>{const r=await fetch("/api/public/web-featured-categories",{cache:"no-store"});if(!r.ok)throw Error("Vitrin kategorileri yüklenemedi");return r.json();},
    staleTime:0,refetchInterval:30000,refetchOnWindowFocus:true,
  });
  const categories=Array.isArray(data?.categories)?data.categories:[];
  if(!categories.length)return null;
  const iconFor=(name:string)=>{const s=name.toLocaleLowerCase("tr-TR");if(/cezve/.test(s))return CezveIcon;if(/süpürge/.test(s))return VacuumIcon;if(/kurutmalı/.test(s))return DryingRackIcon;if(/ısıtıcı|soba/.test(s))return Heater;if(/fırın/.test(s))return OvenIcon;if(/çay/.test(s))return TeaMakerIcon;if(/elektronik|bilgisayar|uydu/.test(s))return Laptop;if(/hırdavat|el alet|nalbur/.test(s))return Wrench;if(/elektrik|aydınlatma/.test(s))return Zap;if(/züccaciye|mutfak|tencere/.test(s))return CookingPot;if(/tekstil|giyim/.test(s))return Shirt;if(/oyuncak/.test(s))return ToyBrick;return Package;};
  return <section aria-label="Seçili ürün kategorileri" className="mx-auto w-full min-w-0 max-w-6xl px-4 pb-1 pt-4 sm:pt-5">
    <B2BScrollRail className="gap-2 pb-2 pt-0.5 md:gap-3">
      {categories.map(name=>{
        const Icon=iconFor(name);
        const card=b2bFeaturedCategoryCard(name);
        const artwork=card?.image || b2bCategoryArtwork(name);
        return <Link key={name} href={b2bCategoryHref(name)}
          className="group flex w-[142px] shrink-0 snap-start min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-950 shadow-sm transition hover:border-[#ffcc00] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500 sm:w-[160px] md:w-[calc((100%-36px)/4)] lg:w-[calc((100%-60px)/6)]">
          <div className="flex aspect-[6/5] w-full items-center justify-center overflow-hidden bg-gradient-to-br from-slate-50 to-slate-200">
            {artwork ? <img src={artwork} alt="" loading="lazy" decoding="async" width={396} height={330}
              className={`h-full w-full transition-transform duration-300 group-hover:scale-105 ${card ? "object-cover" : "object-contain"}`}/>
              : <span className="grid h-14 w-14 place-items-center rounded-xl bg-[#ffc600] text-slate-950"><Icon size={28} aria-hidden="true"/></span>}
          </div>
          <div className="flex min-h-[44px] flex-1 items-center justify-between gap-1.5 border-t border-slate-100 px-2.5 py-2 sm:px-3">
            <span className="min-w-0 text-[11px] font-extrabold leading-tight text-slate-950 sm:text-xs">{card?.label || name}</span>
            <ChevronRight size={16} strokeWidth={2.5} className="shrink-0 text-[#d9a900]" aria-hidden="true"/>
          </div>
        </Link>;
      })}
    </B2BScrollRail>
  </section>;
}
const homepageBenefits = [
  { icon: Truck, title: "Toptan Alım Avantajı", subtitle: "Rekabetçi fiyatlar" },
  { icon: Boxes, title: "Geniş Ürün Çeşidi", subtitle: "Farklı kategoriler, tek platform" },
  { icon: ShieldCheck, title: "Güvenli Alışveriş", subtitle: "B2B’ye özel güvenlik" },
  { icon: Headphones, title: "Hızlı Destek", subtitle: "Her zaman yanınızda" },
];

function HomepageBenefits() {
  return (
    <section aria-label="Çalışkan B2B alışveriş avantajları" className="mx-auto mt-2 w-full min-w-0 max-w-6xl px-4">
      <ul className="grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:grid-cols-4">
        {homepageBenefits.map(({ icon: Icon, title, subtitle }, index) => (
          <li
            key={title}
            className={`flex min-w-0 items-center gap-2 px-2.5 py-3 sm:gap-3 sm:px-4 sm:py-3.5 ${index % 2 === 1 ? "border-l border-slate-200" : ""} ${index >= 2 ? "border-t border-slate-200 md:border-t-0" : ""} ${index === 2 ? "md:border-l" : ""}`}
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#ffc600] text-slate-950 sm:h-10 sm:w-10 sm:rounded-xl">
              <Icon aria-hidden="true" className="h-5 w-5 sm:h-6 sm:w-6" strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-extrabold leading-tight text-slate-950 sm:text-xs lg:text-sm">{title}</p>
              <p className="mt-0.5 text-[10px] leading-snug text-slate-500 sm:text-xs">{subtitle}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function bannerHref(banner:HomeBanner):string|null {
  if(banner.linkType==="category"||banner.linkType==="subcategory"){
    const category=typeof banner.category==="string"?banner.category.trim():"";
    if(!category||category.length>80||/[\x00-\x1f\x7f]/.test(category)||category==="."||category==="..")return null;
    if(banner.linkType==="category")return b2bCategoryHref(category);
    const id=banner.subcategoryId||"";return /^[a-f0-9]{24}$/i.test(id)?b2bSubcategoryHref(category,id.toLowerCase()):null;
  }
  if(banner.linkType==="product"){
    const raw=banner.productId;
    const id=typeof raw==="string"?raw.trim():typeof raw==="number"&&Number.isSafeInteger(raw)&&raw>0?String(raw):"";
    return /^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(id)&&!/^0+$/.test(id)&&!id.startsWith("mp-")?"/urun/"+encodeURIComponent(id):null;
  }
  if(banner.linkType==="page"){
    const pages:Record<string,string>={"/(tabs)":"/","/(tabs)/products":"/#urunler","/(tabs)/discover":"/kategoriler","/(tabs)/menu":"/hesabim"};
    return pages[banner.pagePath||""]||null;
  }
  if(banner.linkType==="url")try{const url=new URL(banner.externalUrl||"");if(url.protocol==="https:"&&!url.username&&!url.password)return url.href;}catch{}
  return null;
}
function HomepageBanners({homepage}:{homepage:B2BHomepageCategories}){
  const banners=homepage.banners||[];
  const [index,setIndex]=useState(0);
  const rail=useRef<HTMLDivElement>(null);
  const pauseUntil=useRef(0);
  const [playing,setPlaying]=useState(true);
  const go=(next:number)=>{
    const el=rail.current;
    if(!el||!banners.length)return;
    el.scrollTo({left:next*el.clientWidth,behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
  };
  useEffect(()=>{
    if(!playing||homepage.sliderAutoPlay===false||banners.length<2)return;
    const timer=window.setInterval(()=>{
      if(document.hidden||Date.now()<pauseUntil.current||rail.current?.contains(document.activeElement)||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
      const el=rail.current;if(!el||!el.clientWidth)return;
      go((Math.round(el.scrollLeft/el.clientWidth)+1)%banners.length);
    },Math.max(2000,homepage.sliderIntervalMs||5000));
    return ()=>window.clearInterval(timer);
  },[banners.length,homepage.sliderAutoPlay,homepage.sliderIntervalMs,playing]);
  if(!banners.length)return null;
  return <section aria-label="Kampanya bannerları" className="mx-auto w-full min-w-0 max-w-6xl px-4 pb-2">
    <div ref={rail} onScroll={()=>{const el=rail.current;if(el?.clientWidth)setIndex(Math.min(banners.length-1,Math.round(el.scrollLeft/el.clientWidth)));}} onPointerDown={()=>{pauseUntil.current=Date.now()+8000;}} onTouchStart={()=>{pauseUntil.current=Date.now()+8000;}} className="flex w-full min-w-0 max-w-full items-start snap-x snap-mandatory overflow-x-auto rounded-md md:rounded-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {banners.map((banner,i)=>{
        const href=bannerHref(banner);
        const desktop=b2bCategoryImage(banner.imageId,1600)||b2bCategoryImage(banner.mobileImageId,1024);
        const mobile=b2bCategoryImage(banner.mobileImageId,1024)||desktop;
        const image=<picture className="block aspect-[4/3] w-full bg-[#171719] md:aspect-[4/1]"><source media="(max-width: 767px)" srcSet={mobile||undefined}/><img src={desktop||undefined} alt={banner.title||"Çalışkan B2B kampanya görseli"} className="block h-full w-full object-contain" loading={i===0?"eager":"lazy"} fetchPriority={i===0?"high":"low"} decoding="async"/></picture>;
        return <div key={banner.id||banner.imageId} className="w-full shrink-0 snap-start overflow-hidden rounded-md md:rounded-2xl">
          {href?<a href={href} className="block">{image}</a>:image}
        </div>;
      })}
    </div>
    {banners.length>1&&<div className="mt-2 flex flex-wrap items-center justify-center gap-2">{banners.map((b,i)=><button key={b.id||b.imageId} type="button" aria-label={`Banner ${i+1}`} aria-current={index===i} onClick={()=>{pauseUntil.current=Date.now()+8000;go(i);}} className={`h-2.5 rounded-full ${index===i?"w-6 bg-[#ffcc00]":"w-2.5 bg-slate-300"}`}/>)}<button type="button" onClick={()=>setPlaying(v=>!v)} className="ml-2 text-xs text-slate-600">{playing?"Duraklat":"Başlat"}</button></div>}
  </section>;
}
