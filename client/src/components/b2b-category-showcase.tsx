import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ChevronDown, ChevronRight, LayoutGrid, Package, Search, X } from "lucide-react";
import { B2BProductCard } from "@/components/b2b-product-card";
import { B2BScrollRail } from "@/components/b2b-scroll-rail";
import { buildCategoryDirectory, categoryMatches, type DirectoryCategory } from "@/lib/b2b-category-directory";
import type { B2BHomepageCategories } from "@/lib/b2b-categories";
import type { UnifiedB2BProduct } from "@/lib/b2b-marketplace-products";

const SHELF_PRODUCTS = 10;
/** With "Tüm Ürünler": four phone rows or two desktop rows before "show all". */
const FIRST_TILES = 11;
const cardWidth = "w-[45%] min-w-[150px] max-w-[190px] shrink-0 snap-start sm:w-[30%] sm:max-w-none md:w-[calc((100%-24px)/3)] lg:w-[calc((100%-36px)/4)] xl:w-[calc((100%-48px)/5)]";
const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500";
const shelfId = (key: string) => "kategori-" + key.replace(/[^\p{L}\p{N}]+/gu, "-");
const siteScroller = () => document.querySelector<HTMLElement>(".b2b-site");

function CategoryPicture({ category, className, small = false }: { category: DirectoryCategory; className: string; small?: boolean }) {
  return <span className={`flex shrink-0 items-center justify-center overflow-hidden ${category.artwork ? "bg-gradient-to-br from-slate-50 to-slate-200" : "bg-white"} ${className}`}>
    {category.image
      ? <img src={category.image} alt="" loading="lazy" decoding="async" draggable={false}
          className={`h-full w-full transition-transform duration-300 group-hover:scale-105 ${category.artwork ? "object-cover" : small ? "object-contain p-1" : "object-contain p-2.5"}`} />
      : <Package aria-hidden="true" className={`${small ? "h-5 w-5" : "h-9 w-9"} text-slate-400`} />}
  </span>;
}

/** Mounts its content shortly before it is scrolled into view; a page with 25 rows stays light. */
function WhenNear({ children, placeholder }: { children: ReactNode; placeholder: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setNear(true); },
      { root: siteScroller(), rootMargin: "700px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);
  return <div ref={ref}>{near ? children : placeholder}</div>;
}

function ShelfPlaceholder({ tall }: { tall: boolean }) {
  return <div aria-hidden="true" className="flex gap-2 overflow-hidden md:gap-3">
    {[0, 1, 2, 3, 4].map(i => <div key={i} className={`${cardWidth} rounded-xl bg-slate-100 ${tall ? "h-[410px]" : "h-[356px]"}`} />)}
  </div>;
}

function Shelf({ products, loggedIn, label, more }: { products: UnifiedB2BProduct[]; loggedIn: boolean; label: string; more?: { href: string; count: number } }) {
  return <WhenNear placeholder={<ShelfPlaceholder tall={loggedIn} />}>
    <B2BScrollRail label="ürünler" className="gap-2 pb-1 md:gap-3">
      {products.map(product => <div key={String(product.id)} className={cardWidth}>
        <B2BProductCard product={product} loggedIn={loggedIn} quickOrder={loggedIn} dense />
      </div>)}
      {more ? <Link href={more.href} aria-label={`${label}: tüm ürünler`}
        className={`group flex w-[132px] shrink-0 snap-start flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 text-center hover:border-amber-400 hover:bg-amber-50 ${focusRing}`}>
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#ffcc00] text-slate-950 transition-transform group-hover:translate-x-0.5"><ChevronRight className="h-5 w-5" aria-hidden="true" /></span>
        <span className="text-xs font-bold leading-snug text-slate-900">Kalan {more.count} ürünü gör</span>
      </Link> : null}
    </B2BScrollRail>
  </WhenNear>;
}

const CategoryShelf = memo(function CategoryShelf({ category, loggedIn }: { category: DirectoryCategory; loggedIn: boolean }) {
  const remaining = category.products.length - SHELF_PRODUCTS;
  const subcategories = category.subcategories.filter(item => item.count > 0);
  return <section id={shelfId(category.key)} data-shelf={category.key} aria-label={category.title}
    className="scroll-mt-[122px] rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
    <div className="mb-3 flex min-w-0 items-center gap-3 sm:mb-4">
      <CategoryPicture category={category} small className="h-12 w-12 rounded-xl border border-slate-100 sm:h-14 sm:w-14" />
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-base font-extrabold leading-tight text-slate-950 sm:text-xl">{category.title}</h2>
        <p className="mt-0.5 text-xs text-slate-500">{category.products.length} ürün</p>
      </div>
      <Link href={category.href} aria-label={`${category.title}: tüm ürünler`}
        className={`inline-flex min-h-10 shrink-0 items-center gap-0.5 rounded-full bg-slate-950 pl-3.5 pr-2.5 text-xs font-bold text-white transition-colors hover:bg-slate-800 ${focusRing}`}>
        Tümünü gör<ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
    {subcategories.length ? <div className="-mx-3 mb-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:mb-4 sm:flex-wrap sm:px-0">
      {subcategories.map(item => <Link key={item.id} href={item.href}
        className={`flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-3 text-xs font-semibold text-slate-800 transition-colors hover:border-amber-400 hover:bg-amber-50 ${focusRing}`}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white">
          {item.image ? <img src={item.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Package aria-hidden="true" className="h-4 w-4 text-slate-400" />}
        </span>
        {item.title}<span className="font-medium text-slate-400">{item.count}</span>
      </Link>)}
    </div> : null}
    <Shelf products={category.products.slice(0, SHELF_PRODUCTS)} loggedIn={loggedIn} label={category.title}
      more={remaining > 0 ? { href: category.href, count: remaining } : undefined} />
  </section>;
});

/** Sticky shortcuts; the category being read is highlighted while the page scrolls. */
function ShelfShortcuts({ shelves }: { shelves: DirectoryCategory[] }) {
  const rail = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | undefined>(shelves[0]?.key);
  const keys = shelves.map(shelf => shelf.key).join("\n");
  useEffect(() => {
    const scroller = siteScroller();
    if (!scroller || typeof IntersectionObserver === "undefined") return;
    // Only the band below the sticky bars counts as "being read"; of the rows inside
    // it, the last one whose heading has reached the bars is the current one.
    const inBand = new Set<HTMLElement>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) inBand.add(entry.target as HTMLElement);
        else inBand.delete(entry.target as HTMLElement);
      }
      const top = scroller.getBoundingClientRect().top + 170;
      const rows = Array.from(inBand).map(el => ({ key: el.dataset.shelf, y: el.getBoundingClientRect().top })).sort((a, b) => a.y - b.y);
      const current = rows.filter(row => row.y <= top).pop() ?? rows[0];
      if (current) setActive(current.key);
    }, { root: scroller, rootMargin: "-130px 0px -60% 0px", threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] });
    scroller.querySelectorAll("[data-shelf]").forEach(section => observer.observe(section));
    return () => observer.disconnect();
  }, [keys]);
  useEffect(() => {
    const el = rail.current;
    const chip = el?.querySelector<HTMLElement>("[aria-current='true']");
    if (el && chip) el.scrollTo({ left: chip.offsetLeft - (el.clientWidth - chip.offsetWidth) / 2, behavior: "smooth" });
  }, [active]);
  const open = (key: string) => {
    const section = document.getElementById(shelfId(key));
    if (!section) return;
    setActive(key);
    section.scrollIntoView({ block: "start" });
    // Rows mounted by this jump can change height; settle on the heading again.
    window.setTimeout(() => section.scrollIntoView({ block: "start" }), 120);
  };
  return <nav aria-label="Kategoriler arasında geçiş" className="sticky top-[60px] z-30 -mx-4 mb-4 border-b border-slate-200 bg-[#f6f7f9]">
    <B2BScrollRail trackRef={rail} className="gap-2 px-4 py-2">
      {shelves.map(shelf => <button key={shelf.key} type="button" onClick={() => open(shelf.key)} aria-current={active === shelf.key ? "true" : undefined}
        className={`min-h-10 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-bold transition-colors ${focusRing} ${active === shelf.key
          ? "border-[#ffcc00] bg-[#ffcc00] text-slate-950" : "border-slate-200 bg-white text-slate-700 hover:border-amber-400"}`}>{shelf.title}</button>)}
    </B2BScrollRail>
  </nav>;
}

export function B2BCategoryShowcase({ homepage, products, loggedIn, isLoading, hasLoadError }: {
  homepage: B2BHomepageCategories; products: UnifiedB2BProduct[]; loggedIn: boolean; isLoading: boolean; hasLoadError: boolean;
}) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const directory = useMemo(() => buildCategoryDirectory(homepage, products), [homepage, products]);
  const search = useDeferredValue(query);
  const searching = search.trim().length > 0;
  const categories = useMemo(() => searching ? directory.categories.filter(category => categoryMatches(category, search)) : directory.categories, [directory, search, searching]);
  const shelves = useMemo(() => searching ? directory.shelves.filter(category => categoryMatches(category, search)) : directory.shelves, [directory, search, searching]);
  const tiles = searching || showAll ? categories : categories.slice(0, FIRST_TILES);
  const others = directory.others;

  return <>
    <div className="mb-4 flex flex-col gap-3 sm:mb-5 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Kategoriler</h1>
        <p className="mt-1 text-sm text-slate-500" role="status">
          {isLoading ? "Ürünler yükleniyor…" : directory.categories.length && products.length ? `${directory.categories.length} kategoride ${products.length} toptan ürün` : "Ürün grubunu seçerek ürünleri görüntüleyin."}
        </p>
      </div>
      <div className="relative w-full md:max-w-sm">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Kategori ara" placeholder="Kategori ara"
          className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-11 text-base text-slate-950 placeholder:text-slate-500 focus:border-slate-950 focus:outline-none focus:ring-2 focus:ring-[#ffcc00]" style={{ fontSize: 16 }} />
        {query ? <button type="button" aria-label="Aramayı temizle" onClick={() => setQuery("")} className={`absolute right-1 top-1 flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 ${focusRing}`}><X className="h-5 w-5" /></button> : null}
      </div>
    </div>

    <section aria-label="Tüm kategoriler" className="mb-5 sm:mb-7">
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6">
        {!searching ? <li className="min-w-0">
          <Link href="/#urunler" className={`group flex h-full flex-col overflow-hidden rounded-xl border border-slate-950 bg-slate-950 text-white shadow-sm transition-shadow hover:shadow-md sm:rounded-2xl ${focusRing}`}>
            <img src="/category-artwork-v1/all.webp" alt="" width={384} height={384} decoding="async" className="aspect-square w-full object-cover" />
            <span className="flex min-h-[52px] flex-1 flex-col items-center justify-center px-1.5 py-2 text-center">
              <span className="text-xs font-extrabold leading-tight sm:text-sm">Tüm Ürünler</span>
              {products.length ? <span className="mt-0.5 text-[11px] text-slate-300">{products.length} ürün</span> : null}
            </span>
          </Link>
        </li> : null}
        {tiles.map(category => <li key={category.key} className="min-w-0">
          <Link href={category.href} className={`group flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-amber-400 hover:shadow-md sm:rounded-2xl ${focusRing}`}>
            <CategoryPicture category={category} className="aspect-square w-full" />
            <span className="flex min-h-[52px] flex-1 flex-col items-center justify-center border-t border-slate-100 px-1.5 py-2 text-center">
              <span className="max-w-full break-words text-xs font-extrabold leading-tight text-slate-950 sm:text-sm">{category.title}</span>
              {category.products.length ? <span className="mt-0.5 text-[11px] text-slate-500">{category.products.length} ürün</span> : null}
            </span>
          </Link>
        </li>)}
        {isLoading && tiles.length < 5 ? [0, 1, 2, 3, 4].map(i => <li key={"bos" + i} aria-hidden="true" className="aspect-[3/4] animate-pulse rounded-xl bg-slate-200/70 sm:rounded-2xl" />) : null}
      </ul>
      {!searching && directory.categories.length > FIRST_TILES ? <button type="button" onClick={() => setShowAll(value => !value)} aria-expanded={showAll}
        className={`mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900 transition-colors hover:border-amber-400 hover:bg-amber-50 ${focusRing}`}>
        <LayoutGrid className="h-4 w-4" aria-hidden="true" />
        {showAll ? "Daha az göster" : `Tüm kategorileri göster (${directory.categories.length})`}
        <ChevronDown className={`h-4 w-4 transition-transform ${showAll ? "rotate-180" : ""}`} aria-hidden="true" />
      </button> : null}
    </section>

    {hasLoadError ? <div role="alert" className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-600">Ürünler şu anda alınamıyor. Sayfayı yenileyerek tekrar deneyin.</div>
    : isLoading && !shelves.length ? <div aria-hidden="true" className="space-y-4">
        {[0, 1].map(i => <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-3 sm:p-5">
          <div className="mb-4 flex items-center gap-3"><div className="h-12 w-12 rounded-xl bg-slate-200" /><div className="h-5 w-40 rounded bg-slate-200" /></div>
          <ShelfPlaceholder tall={false} />
        </div>)}
      </div>
    : searching && !categories.length ? <div className="rounded-2xl border bg-white p-8 text-center">
        <p className="font-bold text-slate-950">“{search.trim()}” adında kategori bulunamadı</p>
        <button type="button" onClick={() => setQuery("")} className={`mt-4 min-h-11 rounded-xl bg-[#ffcc00] px-5 text-sm font-bold text-slate-950 ${focusRing}`}>Tüm kategorileri göster</button>
      </div>
    : <>
      {!searching && shelves.length > 1 ? <ShelfShortcuts shelves={shelves} /> : null}
      <div className="space-y-4 sm:space-y-6">
        {shelves.map(category => <CategoryShelf key={category.key} category={category} loggedIn={loggedIn} />)}
        {!searching && others.products.length ? <section aria-label="Diğer kategoriler" className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
          <h2 className="text-base font-extrabold text-slate-950 sm:text-xl">Diğer Kategoriler</h2>
          <div className="-mx-3 my-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:px-0">
            {others.categories.map(category => <Link key={category.key} href={category.href}
              className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:border-amber-400 hover:bg-amber-50 ${focusRing}`}>
              {category.title}<span className="font-medium text-slate-400">{category.products.length}</span>
            </Link>)}
          </div>
          <Shelf products={others.products.slice(0, 24)} loggedIn={loggedIn} label="Diğer kategoriler" />
        </section> : null}
      </div>
    </>}
  </>;
}
