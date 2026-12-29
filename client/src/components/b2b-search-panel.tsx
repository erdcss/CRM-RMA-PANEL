import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight, Clock, Package, Search, X } from "lucide-react";
import { trackSearch } from "@/lib/analytics";
import { unifiedProductHref, type UnifiedB2BProduct } from "@/lib/b2b-marketplace-products";
import { availableProductsFirst } from "@/lib/b2b-homepage-products";
import { newestB2BProducts, searchB2BProducts } from "@/lib/b2b-product-search";
import { addRecent, readRecent, saveRecent } from "@/lib/b2b-recent-activity";

const PLACEHOLDER = "Ürün, stok kodu veya satıcı ara";
const RESULT_PAGE = 24;

/** The header field: looks like the search input but opens the search window. */
export function B2BSearchTrigger({ query, onOpen, onClear }: { query: string; onOpen: () => void; onClear: () => void }) {
  return (
    <div role="search" className="relative flex min-w-0 items-center">
      <button
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-label={query ? `Aramayı düzenle: ${query}` : PLACEHOLDER}
        className="flex h-11 w-full min-w-0 cursor-text items-center gap-2 rounded-xl border border-[#ffcc00] bg-slate-50 pl-3 pr-11 text-left shadow-sm transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffcc00]/50 md:h-12 md:rounded-full md:border-slate-300 md:bg-white md:pl-6 md:pr-14 md:shadow-none md:hover:border-slate-950 md:focus-visible:ring-slate-950"
      >
        <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-600 md:hidden" />
        <span className={`truncate ${query ? "text-slate-950" : "text-slate-500"}`}>{query || PLACEHOLDER}</span>
        <span aria-hidden="true" className="absolute right-1.5 hidden h-9 w-9 items-center justify-center rounded-full bg-[#0b0b0c] text-[#ffcc00] md:flex"><Search className="h-[18px] w-[18px]" strokeWidth={2.6} /></span>
      </button>
      {query ? <button type="button" aria-label="Aramayı temizle" onClick={onClear} className="absolute right-1 flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-amber-100 md:right-12 md:rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500"><X className="h-5 w-5" /></button> : null}
    </div>
  );
}

function SearchProductCard({ product, loggedIn, onSelect }: { product: UnifiedB2BProduct; loggedIn: boolean; onSelect: () => void }) {
  const image = product.image_data || product.image_url || product.images?.[0];
  const formatPrice = (value: unknown) => Number(value).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
  const hasPrice = loggedIn && product.price != null;
  const discounted = hasPrice && product.original_price != null && Number(product.original_price) > Number(product.price);
  const stock = Math.max(0, Number(product.stock) || 0);
  const minimum = Math.max(1, Number(product.units_per_box) || 1) * Math.max(1, Number(product.min_order_qty) || 1);
  // Same rule as the catalog card: guests see no stock state and backorder items stay orderable.
  const unavailable = loggedIn && product.allow_backorder !== true && stock < minimum;
  return (
    <Link
      href={unifiedProductHref(product)}
      onClick={event => {
        // A new-tab click leaves this window open.
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) onSelect();
      }}
      className="flex h-[76px] w-[228px] shrink-0 snap-start items-center gap-2.5 overflow-hidden rounded-xl p-2 border border-slate-200 bg-white transition hover:border-amber-400 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400"
    >
      <div className="flex h-[58px] w-[58px] shrink-0 items-center justify-center">
        {image
          ? <img src={image} alt="" loading="lazy" decoding="async" draggable={false} className={`h-full w-full object-contain ${unavailable ? "opacity-50 grayscale-[40%]" : ""}`} />
          : <Package className="h-7 w-7 text-slate-300" aria-hidden="true" />}
      </div>
      <div className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-xs font-bold leading-4 text-[#0b192d]">{product.name || "Ürün"}</span>
        <span className="mt-1 flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
          {hasPrice ? <>
            <strong className={`text-[13px] font-black ${discounted ? "text-red-600" : "text-[#0b192d]"}`}>{formatPrice(product.price)}</strong>
            {discounted && !unavailable ? <span className="truncate text-[11px] text-slate-500 line-through">{formatPrice(product.original_price)}</span> : null}
            {!discounted && !unavailable ? <span className="truncate text-[10px] font-semibold text-green-700">+KDV dahil</span> : null}
          </> : unavailable ? null : <span className="truncate text-[11px] font-semibold text-slate-500">Fiyat için giriş yapın</span>}
          {unavailable ? <span className="truncate text-[11px] font-semibold text-rose-600">{stock === 0 ? "Stokta yok" : "Stok yetersiz"}</span> : null}
        </span>
      </div>
    </Link>
  );
}

function ProductRow({ title, action, products, loggedIn, onSelect, stacked = false }: {
  /** Three short rows that scroll sideways together, for search results. */
  stacked?: boolean;
  title: string; action?: ReactNode; products: UnifiedB2BProduct[]; loggedIn: boolean; onSelect: (product: UnifiedB2BProduct) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(RESULT_PAGE);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = () => {
    const element = rail.current;
    if (!element) return;
    const left = element.scrollWidth - element.clientWidth - element.scrollLeft;
    const next = { start: element.scrollLeft <= 2, end: left <= 2 };
    setEdges(current => current.start === next.start && current.end === next.end ? current : next);
    if (left < 600) setVisibleCount(count => count < products.length ? count + RESULT_PAGE : count);
  };
  // New results always start from the first product.
  useEffect(() => {
    if (rail.current) rail.current.scrollLeft = 0;
    setVisibleCount(RESULT_PAGE);
  }, [products]);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [products, visibleCount]);

  const move = (direction: number) => {
    const element = rail.current;
    if (!element) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: reduced ? "auto" : "smooth" });
  };
  const arrow = "hidden h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800 transition hover:border-amber-400 hover:bg-amber-50 disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:bg-white md:flex";

  return (
    <section aria-label={title}>
      <div className="mb-1 flex min-h-9 items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-sm font-extrabold text-slate-950">{title}</h3>
        {action}
        {edges.start && edges.end ? null : <>
          <button type="button" aria-label={`${title}: önceki ürünler`} disabled={edges.start} onClick={() => move(-1)} className={arrow}><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" aria-label={`${title}: sonraki ürünler`} disabled={edges.end} onClick={() => move(1)} className={arrow}><ChevronRight className="h-4 w-4" /></button>
        </>}
      </div>
      <div ref={rail} onScroll={measure} className={`-mx-4 snap-x scroll-px-4 gap-2 overflow-x-auto overscroll-x-contain px-4 pb-1 [scrollbar-width:none] sm:-mx-5 sm:scroll-px-5 sm:px-5 [&::-webkit-scrollbar]:hidden ${stacked && products.length > 3 ? "grid auto-cols-max grid-flow-col grid-rows-3" : "flex"}`}>
        {products.slice(0, visibleCount).map(product => <SearchProductCard key={String(product.id)} product={product} loggedIn={loggedIn} onSelect={() => onSelect(product)} />)}
      </div>
    </section>
  );
}

type PanelProps = {
  products: UnifiedB2BProduct[];
  isLoading: boolean;
  loggedIn: boolean;
  customerId: number | null;
  initialQuery: string;
  inputRef: RefObject<HTMLInputElement>;
  onClose: () => void;
  onShowAll: (query: string) => void;
};

function SearchPanelContent({ products, isLoading, loggedIn, customerId, initialQuery, inputRef, onClose, onShowAll }: PanelProps) {
  const [query, setQuery] = useState(initialQuery);
  const [searches, setSearches] = useState(() => readRecent("searches", customerId));
  const [viewedIds, setViewedIds] = useState(() => readRecent("products", customerId));
  const clean = query.trim();
  const deferredQuery = useDeferredValue(clean);

  useEffect(() => {
    setSearches(readRecent("searches", customerId));
    setViewedIds(readRecent("products", customerId));
  }, [customerId]);
  useEffect(() => {
    if (clean.length < 2 || clean === initialQuery) return;
    const timer = window.setTimeout(() => { void trackSearch(clean); }, 700);
    return () => window.clearTimeout(timer);
  }, [clean, initialQuery]);

  const results = useMemo(
    () => deferredQuery ? availableProductsFirst(searchB2BProducts(products, deferredQuery)) : [],
    [products, deferredQuery],
  );
  const viewed = useMemo(() => {
    const byId = new Map(products.map(product => [String(product.id), product]));
    return viewedIds.map(id => byId.get(id)).filter((product): product is UnifiedB2BProduct => Boolean(product));
  }, [products, viewedIds]);
  const newest = useMemo(() => newestB2BProducts(products, 20), [products]);

  const remember = () => {
    if (clean.length >= 2) {
      addRecent("searches", clean, customerId);
      setSearches(readRecent("searches", customerId));
    }
  };
  const select = (product: UnifiedB2BProduct) => {
    remember();
    addRecent("products", String(product.id), customerId);
    onClose();
  };
  const updateSearches = (next: string[]) => {
    saveRecent("searches", next, customerId);
    setSearches(next);
  };
  const textButton = "min-h-9 shrink-0 rounded-lg px-2 text-xs font-bold text-amber-800 hover:bg-amber-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500";
  const newestRow = newest.length > 0
    ? <ProductRow title="Yeni Eklenen Ürünler" products={newest} loggedIn={loggedIn} onSelect={select} />
    : null;

  return <>
    <form
      role="search"
      className="flex shrink-0 items-center gap-2 border-b border-slate-200 px-4 py-3 sm:px-5"
      onSubmit={event => {
        event.preventDefault();
        remember();
        inputRef.current?.blur();
      }}
    >
      <div className="relative flex min-w-0 flex-1 items-center">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 h-5 w-5 text-slate-600" />
        {/* 16px text prevents iOS from zooming the page on focus. */}
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label={PLACEHOLDER}
          placeholder={PLACEHOLDER}
          maxLength={100}
          value={query}
          onChange={event => setQuery(event.target.value)}
          className={`h-12 w-full min-w-0 rounded-xl border border-[#ffcc00] bg-slate-50 pl-10 ${query ? "pr-11" : "pr-2"} text-base text-slate-950 outline-none placeholder:text-slate-500 focus:bg-white focus:ring-2 focus:ring-[#ffcc00]/50`}
        />
        {query ? <button type="button" aria-label="Yazıyı temizle" onClick={() => { setQuery(""); inputRef.current?.focus(); }} className="absolute right-1 flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-amber-100"><X className="h-5 w-5" /></button> : null}
      </div>
      <button type="button" onClick={onClose} className="h-12 shrink-0 rounded-xl px-2 text-sm font-bold text-slate-800 hover:bg-slate-100 sm:px-4">Kapat</button>
    </form>

    <p role="status" className="sr-only">{!clean ? "" : isLoading ? "Ürünler yükleniyor" : `${results.length} ürün bulundu`}</p>
    <div
      // Scrolling the lists puts the phone keyboard away so nothing stays behind it.
      onTouchMove={() => { if (document.activeElement === inputRef.current) inputRef.current?.blur(); }}
      className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4 pt-2 sm:px-5"
    >
      {clean ? <>
        {results.length > 0 ? (
          <ProductRow
            title={`Arama Sonuçları (${results.length})`}
            products={results}
            stacked
            loggedIn={loggedIn}
            onSelect={select}
            action={<button type="button" className={textButton} onClick={() => { remember(); onShowAll(clean); }}>Tümünü gör</button>}
          />
        ) : isLoading ? (
          <p className="py-10 text-center text-sm text-slate-600">Ürünler yükleniyor…</p>
        ) : <>
          <div className="py-4 text-center">
            <h3 className="break-words font-bold text-slate-950">“{clean}” için ürün bulunamadı</h3>
            <p className="mt-1 text-sm text-slate-600">Farklı bir ürün adı veya stok kodu deneyin.</p>
          </div>
          {newestRow}
        </>}
      </> : <>
        {searches.length > 0 ? (
          <section aria-label="Son Aramalar">
            <div className="mb-1 flex min-h-9 items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-950">Son Aramalar</h3>
              <button type="button" className={textButton} onClick={() => updateSearches([])}>Temizle</button>
            </div>
            <ul className="-mx-4 flex gap-2 overflow-x-auto overscroll-x-contain px-4 pb-1 [scrollbar-width:none] sm:-mx-5 sm:px-5 [&::-webkit-scrollbar]:hidden">
              {searches.map(item => (
                <li key={item} className="flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-50 hover:border-amber-400">
                  <button type="button" onClick={() => setQuery(item)} className="flex h-10 items-center gap-2 rounded-l-full pl-3 text-sm font-semibold text-slate-800">
                    <Clock className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="max-w-[180px] truncate">{item}</span>
                  </button>
                  <button type="button" aria-label={`${item} aramasını sil`} onClick={() => updateSearches(searches.filter(value => value !== item))} className="flex h-10 w-9 items-center justify-center rounded-r-full text-slate-500 hover:text-slate-950"><X className="h-3.5 w-3.5" /></button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {viewed.length > 0 ? (
          <ProductRow
            title="Son Baktığınız Ürünler"
            products={viewed}
            loggedIn={loggedIn}
            onSelect={select}
            action={<button type="button" className={textButton} onClick={() => { saveRecent("products", [], customerId); setViewedIds([]); }}>Temizle</button>}
          />
        ) : null}
        {newestRow ?? <p className="py-10 text-center text-sm text-slate-600">{isLoading ? "Ürünler yükleniyor…" : "Aramak istediğiniz ürünü yazın."}</p>}
      </>}
    </div>
  </>;
}

/** Search window that drops from the header over a darkened page (desktop and mobile). */
export function B2BSearchPanel({ open, ...props }: PanelProps & { open: boolean }) {
  const reduceMotion = useReducedMotion();
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) props.onClose(); }}>
      <AnimatePresence>
        {open ? (
          <Dialog.Portal forceMount key="b2b-search">
            <Dialog.Overlay forceMount asChild>
              <motion.div
                className="fixed inset-0 z-[110] bg-black/65"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.22 }}
              />
            </Dialog.Overlay>
            <Dialog.Content
              forceMount
              asChild
              aria-describedby={undefined}
              onOpenAutoFocus={event => {
                event.preventDefault();
                if (document.activeElement instanceof HTMLElement && document.activeElement !== props.inputRef.current) opener.current = document.activeElement;
                props.inputRef.current?.focus();
              }}
              onCloseAutoFocus={event => {
                event.preventDefault();
                opener.current?.focus({ preventScroll: true });
              }}
            >
              <motion.div
                className="fixed inset-x-0 top-0 z-[111] mx-auto flex max-h-[75dvh] w-full max-w-3xl origin-top flex-col overflow-hidden rounded-b-2xl bg-white pt-[env(safe-area-inset-top,0px)] text-slate-950 shadow-2xl outline-none md:top-3 md:w-[calc(100%-2.5rem)] md:rounded-2xl"
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -28, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -20, scale: 0.985 }}
                transition={{ duration: reduceMotion ? 0 : 0.26, ease: [0.22, 1, 0.36, 1] }}
              >
                <Dialog.Title className="sr-only">Ürün arama</Dialog.Title>
                <SearchPanelContent {...props} />
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
