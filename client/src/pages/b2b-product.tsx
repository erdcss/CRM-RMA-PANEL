import { useEffect, useMemo, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { trackProductView, trackMetaProductView, trackCustomerProductVisit, trackCustomerProductDuration } from "@/lib/analytics";
import { metaConsent, trackMetaEvent } from "@/lib/meta-pixel";
import { useQuery } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import { ArrowLeft, BadgeCheck, Bell, ChevronLeft, ChevronRight, CreditCard, Minus, Package, PackageX, Plus, ShoppingCart, ShoppingBag, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { B2BHeader } from "@/components/b2b-header";
import { B2BFooter } from "@/components/b2b-footer";
import { B2BProductCard } from "@/components/b2b-product-card";
import { B2BTimedOffer } from "@/components/b2b-timed-offer";
import { B2BNewArrivalBadge } from "@/components/b2b-new-arrival-badge";
import { useBranding } from "@/hooks/use-branding";
import { addB2BCartItem, refreshB2BCart } from "@/lib/b2b-cart";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { loadApprovedSupplierProduct, loadApprovedSupplierProducts, type UnifiedB2BProduct } from "@/lib/b2b-marketplace-products";
import { addRecent } from "@/lib/b2b-recent-activity";
import { b2bThumbnailUrl, collectB2BProductImages, galleryIndexAfterMove } from "@/lib/b2b-product-gallery";
import { sizedBrandImage } from "@/lib/brand-image";

type SessionUser = {
  id?: number;
  role?: string;
  isActive?: boolean;
};


async function loadSession(): Promise<SessionUser | null> {
  const response = await fetch("/api/auth/me", { credentials: "include" });
  if (!response.ok) return null;
  return response.json();
}

async function loadAvailableProducts(): Promise<UnifiedB2BProduct[]> {
  const response = await fetch("/api/b2b/products?compact=1", { credentials: "include" });
  if (!response.ok) throw new Error("Ürün listesi yüklenemedi");
  const products: unknown = await response.json();
  return Array.isArray(products) ? products as UnifiedB2BProduct[] : [];
}

async function loadProduct(id: string): Promise<UnifiedB2BProduct> {
  if (id.startsWith("mp-")) return loadApprovedSupplierProduct(id);
  const response = await fetch(`/api/b2b/products/${encodeURIComponent(id)}?compact=1`, { credentials: "include" });
  if (!response.ok) throw new Error(response.status === 404 ? "Ürün bulunamadı" : "Ürün yüklenemedi");
  return response.json();
}

export default function B2BProductPage() {
  const { toast } = useToast();
  const { data: branding } = useBranding();
  const [, params] = useRoute("/urun/:id");
  const id = params?.id || "";
  const { data: session } = useQuery({
    queryKey: ["/api/auth/me"],
    queryFn: loadSession,
    retry: false,
    staleTime: 15_000,
  });
  const loggedIn =
    session?.role === "b2b_customer" &&
    session?.isActive === true;
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [added,setAdded] = useState(false);
  const [imageIndex,setImageIndex] = useState(0);
  const [currentImageResolution,setCurrentImageResolution]=useState<"critical"|"low"|null>(null);
  const swipeStart = useRef<{ x:number; y:number } | null>(null);
  const arrivalsRailRef = useRef<HTMLDivElement>(null);
  const lastMetaViewedProduct = useRef<string | null>(null);
  const [metaConsentRevision, setMetaConsentRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setMetaConsentRevision(value => value + 1);
    window.addEventListener("caliskan-meta-consent-change",refresh);
    return () => window.removeEventListener("caliskan-meta-consent-change",refresh);
  }, []);
  useEffect(()=>setImageIndex(0),[id]);
  useEffect(()=>{if(!added)return;const t=window.setTimeout(()=>setAdded(false),2400);return ()=>window.clearTimeout(t);},[added]);

  const { data: product, isLoading, error } = useQuery({
    queryKey: ["/api/b2b/products", id, loggedIn ? session?.id : "guest"],
    queryFn: () => loadProduct(id),
    enabled: Boolean(id),
    staleTime: 30_000,
    // The session answer changes the key: keep this product on screen while its price loads.
    placeholderData: previous => previous && String(previous.id) === id ? previous : undefined,
  });

  const { data: ownProducts = [], isLoading: loadingOwn } = useQuery<UnifiedB2BProduct[]>({
    queryKey: ["/api/b2b/products", loggedIn ? session?.id : "guest"],
    queryFn: loadAvailableProducts,
    enabled: session !== undefined,
    staleTime: 30_000,
  });
  const { data: supplierProducts = [], isLoading: loadingSuppliers } = useQuery<UnifiedB2BProduct[]>({
    queryKey: ["/api/marketplace/products", loggedIn ? "member" : "guest"],
    queryFn: loadApprovedSupplierProducts,
    enabled: session !== undefined,
    staleTime: 30_000,
  });
  const hasCampaign = loggedIn && product?.price != null && product.original_price != null && Number(product.original_price) > Number(product.price);
  const formatProductPrice = (value: unknown) => Number(value).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
  const productImages = useMemo(()=>collectB2BProductImages(product),[product]);
  const currentImageIndex=Math.min(imageIndex,Math.max(0,productImages.length-1));
  const currentImage=productImages[currentImageIndex]||null;
  useEffect(()=>setCurrentImageResolution(null),[currentImage]);
  const goToImage=(direction:-1|1)=>{
    setImageIndex(prev=>galleryIndexAfterMove(prev,productImages.length,direction));
  };
  const onGalleryTouchStart=(event:TouchEvent<HTMLDivElement>)=>{
    const touch=event.touches[0];
    if(touch)swipeStart.current={x:touch.clientX,y:touch.clientY};
  };
  const onGalleryTouchEnd=(event:TouchEvent<HTMLDivElement>)=>{
    const start=swipeStart.current;
    swipeStart.current=null;
    const touch=event.changedTouches[0];
    if(!start||!touch||productImages.length<=1)return;
    const dx=touch.clientX-start.x;
    const dy=touch.clientY-start.y;
    if(Math.abs(dx)<45||Math.abs(dx)<=Math.abs(dy)*1.2)return;
    goToImage(dx<0?1:-1);
  };

  // Include only live, approved listings returned by the public catalog APIs.
  // Use actual creation time rather than array position or unrelated product IDs.
  const newArrivals = useMemo(() => {
    return [...ownProducts, ...supplierProducts]
      .filter(item => String(item.id) !== String(id))
      .sort((a, b) => {
        const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return (Number.isFinite(dateB) ? dateB : 0) - (Number.isFinite(dateA) ? dateA : 0);
      })
      .slice(0, 12);
  }, [ownProducts, supplierProducts, id]);

  useEffect(() => {
    if (product?.id) void trackProductView(product.id, product.name);
  }, [product?.id, product?.name]);

  // Feeds "Son Baktığınız Ürünler" in the homepage search window.
  useEffect(() => {
    if (product?.id && session !== undefined) addRecent("products", String(product.id), loggedIn ? session?.id : null);
  }, [product?.id, session, loggedIn]);

  // A product opened before the visitor accepts advertising cookies must
  // still send its first ViewContent after that explicit consent is granted.
  useEffect(() => {
    if (!product?.id || metaConsent() !== "granted") return;
    const key = String(product.id);
    if (lastMetaViewedProduct.current === key) return;
    const sentId = trackMetaProductView(product.id, product.name, Number(product.price || 0));
    if (sentId) lastMetaViewedProduct.current = key;
  }, [product?.id, product?.name, product?.price, metaConsentRevision]);

  useEffect(() => {
    if (!loggedIn || !product?.id) return;
    const productId = product.id;
    const name = product.name;
    trackCustomerProductVisit(productId, name);
    let activeSince = document.hidden ? 0 : Date.now();
    const flush = () => {
      if (!activeSince) return;
      const elapsed = Math.floor((Date.now() - activeSince) / 1000);
      activeSince = Date.now();
      // Do not count idle or background time as product viewing.
      if (elapsed > 0 && elapsed <= 120) trackCustomerProductDuration(productId, name, elapsed);
    };
    const visibility = () => {
      if (document.hidden) { flush(); activeSince = 0; }
      else activeSince = Date.now();
    };
    const interval = window.setInterval(flush, 30000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", flush);
    return () => {
      flush();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [loggedIn, product?.id, product?.name]);

  if (isLoading) {
    return <div className="min-h-screen grid place-items-center bg-[#f6f7f9] text-slate-500">Ürün yükleniyor…</div>;
  }

  if (!product || error) {
    return (
      <div className="min-h-screen grid place-items-center bg-[#f6f7f9] p-6">
        <div className="rounded-2xl border bg-white p-8 text-center">
          <Package className="mx-auto h-10 w-10 text-slate-300" />
          <h1 className="mt-3 text-xl font-bold">Ürün bulunamadı</h1>
          <Button asChild className="mt-5"><Link href="/">Ürünlere dön</Link></Button>
        </div>
      </div>
    );
  }

  const image = productImages[0] || null;
  const isSupplier = product.marketplace === true && Boolean(product.marketplace_product_id && product.seller_slug);
  const pack = Math.max(1, Number(product.units_per_box || 1));
  const min = Math.max(1, Number(product.min_order_qty || 1));
  const stock = Math.max(0, Number(product.stock || 0));
  const maxBoxes = product.allow_backorder===true ? Math.max(min,10000) : Math.max(0, Math.floor(stock / pack));
  const soldOut = stock === 0;
  const cannotOrder = loggedIn && maxBoxes < min;
  const effectiveQuantity = Math.min(
    maxBoxes || min,
    Math.max(min, quantity < min ? min : quantity),
  );
  const boxTotal = Number(product.price || 0) * pack * effectiveQuantity;

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-slate-950">
      <B2BHeader />

      <main className="mx-auto max-w-7xl px-3 py-3 sm:px-5 sm:py-6">
        <Link href="/" className="mb-4 inline-flex items-center text-sm font-medium text-slate-500 hover:text-slate-950">
          <ArrowLeft className="mr-2 h-4 w-4" /> Ürünlere dön
        </Link>

        <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-5">
          {/* Keep the image card compact rather than stretching it to the details column.
              On desktop it follows the product details while scrolling, then stops at
              the end of this grid row. Mobile keeps the natural document flow. */}
          <section className="min-w-0 self-start overflow-hidden rounded-2xl border bg-white lg:sticky lg:top-20"
            aria-label="Ürün görsel galerisi">
            <div className="relative flex aspect-square max-h-[420px] w-full lg:max-h-[620px] items-center justify-center overflow-hidden bg-white touch-pan-y"
              onTouchStart={onGalleryTouchStart} onTouchEnd={onGalleryTouchEnd}>
              <B2BNewArrivalBadge createdAt={product.created_at} size="detail" />
               {currentImage ? (
                <img key={currentImage}
                  src={currentImage}
                  alt={`${product.name || "Ürün"} - ${currentImageIndex+1}. görsel`}
                  className={(currentImageResolution==="critical"?"max-h-[180px] max-w-[180px]":
                    currentImageResolution==="low"?"max-h-[320px] max-w-[320px]":"h-full w-full")+
                    " select-none object-contain p-4 sm:p-5"}
                  onLoad={e=>{
                    const edge=Math.max(e.currentTarget.naturalWidth,e.currentTarget.naturalHeight);
                    setCurrentImageResolution(edge<200?"critical":edge<800?"low":null);
                  }}
                  loading={currentImageIndex===0?"eager":"lazy"}
                  decoding="async" draggable={false}/>
              ) : (
                <Package className="h-24 w-24 text-slate-200" aria-label="Ürün görseli yok"/>
              )}
              {productImages.length>1?<>
                <button type="button" aria-label="Önceki ürün görseli"
                  onClick={()=>goToImage(-1)}
                  className="absolute left-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-800 shadow-sm backdrop-blur hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500 sm:left-3">
                  <ChevronLeft className="h-5 w-5"/>
                </button>
                <button type="button" aria-label="Sonraki ürün görseli"
                  onClick={()=>goToImage(1)}
                  className="absolute right-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-800 shadow-sm backdrop-blur hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500 sm:right-3">
                  <ChevronRight className="h-5 w-5"/>
                </button>
              </>:null}
              {currentImageResolution&&<span className="absolute bottom-3 left-3 max-w-[68%] rounded-md bg-slate-100/95 px-2 py-1 text-[10px] font-medium text-slate-600">
                Kaynak fotoğraf düşük çözünürlüklü
              </span>}
              {productImages.length>0?
                <span aria-live="polite" className="absolute bottom-3 right-3 rounded-full bg-slate-950/85 px-3 py-1.5 text-xs font-bold tabular-nums text-white shadow-sm">
                  {currentImageIndex+1} / {productImages.length}
                </span>:null}
            </div>
            {productImages.length>1?
              <div className="flex gap-2 overflow-x-auto border-t border-slate-100 p-2.5 [-webkit-overflow-scrolling:touch] sm:p-3"
                aria-label="Ürün görselleri, küçük önizlemeler">
                {productImages.map((src,index)=>
                  <button key={index} type="button" onClick={()=>setImageIndex(index)}
                    aria-label={`${index+1}. ürün görselini göster`}
                    aria-current={index===currentImageIndex?"true":undefined}
                    className={`h-[65px] w-[65px] shrink-0 overflow-hidden rounded-xl border-2 bg-white p-1 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 sm:h-[72px] sm:w-[72px] ${index===currentImageIndex?"border-blue-600":"border-slate-100 hover:border-slate-300"}`}>
                    <img src={b2bThumbnailUrl(src)} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-contain"/>
                  </button>
                )}
              </div>:null}
          </section>

          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-6">
            <div className="text-xs text-slate-500">Stok Kodu: <b className="text-slate-700">{product.sku || "—"}</b></div>
            <h1 className="mt-2 break-words text-base font-medium leading-snug text-slate-900 sm:text-xl">{product.name || "Ürün"}</h1>
            <Link
               href={isSupplier ? "/magaza/" + encodeURIComponent(product.seller_slug!) : "/"}
               className="mt-4 flex items-center gap-3 rounded-xl border border-slate-200 bg-blue-50/50 p-3 transition hover:border-blue-300 hover:bg-blue-50"
               aria-label={isSupplier ? "Satıcı mağazasını görüntüle" : "Çalışkan B2B mağazasını görüntüle"}
             >
               <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white text-amber-900">
                 {(isSupplier ? product.seller_logo_url : (branding?.b2b_logo || branding?.b2b_mobile_logo)) ? (
                   <img
                     src={(isSupplier ? product.seller_logo_url : sizedBrandImage(branding?.b2b_logo || branding?.b2b_mobile_logo, 512)) || ""}
                     alt={(isSupplier ? product.seller_name || "Tedarikçi" : "Çalışkan B2B") + " logosu"}
                     className="h-full w-full object-contain p-1"
                   />
                 ) : <Store className="h-6 w-6"/>}
               </span>
               <span className="min-w-0 flex-1">
                 <span className="flex items-center gap-1 text-sm font-semibold">
                   <span className="truncate">{isSupplier ? product.seller_name || "Onaylı tedarikçi" : "Çalışkan B2B"}</span>
                   <BadgeCheck className="h-4 w-4 shrink-0 text-green-600" aria-label="Doğrulanmış satıcı"/>
                 </span>
                 <span className="mt-1 block text-xs font-medium text-blue-700">
                   {isSupplier ? "Mağazayı görüntüle →" : "Çalışkan mağazasını gör →"}
                 </span>
               </span>
             </Link>
             {cannotOrder ? (
               <div role="status" aria-live="polite" className="mt-4 flex items-start gap-3 rounded-xl border border-rose-100 bg-rose-50 p-4 text-rose-900">
                 <PackageX className="mt-0.5 h-7 w-7 shrink-0 text-red-600" aria-hidden="true" />
                 <div>
                   <h2 className="text-base font-extrabold text-red-700 sm:text-lg">
                     {soldOut ? "Stoklar Tükenmiştir" : "Sipariş İçin Yeterli Stok Yok"}
                   </h2>
                   <p className="mt-1 text-sm leading-6 text-slate-600">
                     {soldOut
                       ? "Bu ürünümüzün stokları şu anda tükenmiştir."
                       : "Mevcut stok, minimum koli siparişini karşılamıyor."}
                   </p>
                 </div>
               </div>
             ) : null}
             {product.description ? (
              <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                {product.description}
              </p>
            ) : null}
            {product.collection_name ? <div className="mt-2 text-sm text-slate-500">{product.collection_name}</div> : null}

            <div className="mt-5 border-y py-4">
              {loggedIn && product.price !== null && product.price !== undefined ? (
                <div className="mb-2 inline-flex items-center rounded-md bg-green-100 px-2.5 py-1 text-xs font-extrabold text-green-800">
                  Havale/EFT %4 indirimli fiyat: {formatProductPrice(Number(product.price) * 0.96)}
                </div>
              ) : null}
              <div className="text-sm text-slate-500">B2B fiyatı</div>
              {hasCampaign && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-sm text-slate-400 line-through">{formatProductPrice(product.original_price)}</span>
                  <span className="rounded-md bg-red-50 px-2 py-1 text-xs font-extrabold text-red-700">KAMPANYALI FİYAT</span>
                </div>
              )}
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="b2b-product-price-row">
                <div className={`text-2xl font-black sm:text-4xl ${cannotOrder ? "text-slate-400" : hasCampaign ? "text-red-600" : "text-slate-950"}`}>
                  {loggedIn && product.price !== null && product.price !== undefined ? formatProductPrice(product.price) : "Fiyat için giriş yapın"}
                </div>
                {loggedIn && product.price !== null && product.price !== undefined && <span className="rounded-md bg-green-700 px-2 py-1 text-xs font-bold leading-5 text-white" data-testid="b2b-vat-inclusive-note">+KDV dahil</span>}
              </div>
              {loggedIn ? (
                <div className="mt-1 text-xs text-slate-500">
                  Birim fiyat · Koli içi {pack} adet
                </div>
              ) : (
                <Button asChild className="mt-4 bg-slate-950 text-white hover:bg-slate-800">
                  <Link href="/uye-girisi">İşletme hesabıyla giriş yap</Link>
                </Button>
              )}
            </div>

            {product.timed_campaign_end_at ? <B2BTimedOffer endAt={product.timed_campaign_end_at} title={product.timed_campaign_title} stock={loggedIn ? product.stock : null} unitsPerBox={product.units_per_box}/> : null}
            <div className="mt-5 grid grid-cols-2 gap-2 sm:gap-3">
              <Info icon={<Package className="h-6 w-6 sm:h-8 sm:w-8" />} label="Koli içi" value={`${pack} adet`} />
              <Info icon={<ShoppingCart className="h-6 w-6 sm:h-8 sm:w-8" />} label="Min. alım" value={`${min} koli`} amber />
            </div>

            {product.allow_backorder&&<p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Tedarik durumuna göre teslimat süresi değişebilir.</p>}
            {loggedIn && cannotOrder ? (
              <div className="mt-5 space-y-3">
                <button type="button" disabled aria-disabled="true"
                  className="flex min-h-12 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-slate-200 px-4 py-3 font-bold text-slate-500">
                  <ShoppingBag className="h-5 w-5" aria-hidden="true"/>
                  Satın Alınamaz
                </button>
                <Link href="/hesabim?tab=support"
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-red-300 bg-rose-50 px-4 py-3 text-center font-bold text-red-700 transition hover:bg-rose-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500">
                  <Bell className="h-5 w-5" aria-hidden="true"/>
                  Stok Bilgisi İçin Destek Talebi Oluştur
                </Link>
              </div>
            ) : loggedIn ? (
              <div className="mt-4 rounded-xl border border-slate-200 p-3 sm:p-4">
                <div className="flex min-w-0 flex-col gap-4">
                  <div>
                    <div className="text-sm font-semibold">Sipariş edilen koli adedi</div>
                    <div className="mt-1 text-xs text-slate-500">
                      Minimum {min} koli · {pack} adet/koli
                    </div>
                    <div className="mt-3 inline-flex items-center rounded-lg border bg-white">
                      <button
                        type="button"
                        className="flex h-10 w-10 items-center justify-center hover:bg-slate-50 disabled:opacity-40"
                        disabled={effectiveQuantity <= min}
                        onClick={() => setQuantity(Math.max(min, effectiveQuantity - 1))}
                        aria-label="Adedi azalt"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        type="number"
                        min={min}
                        max={maxBoxes}
                        value={effectiveQuantity}
                        onChange={(event) => {
                          const next = Number.parseInt(event.target.value || String(min), 10);
                          setQuantity(Math.min(maxBoxes || min, Math.max(min, next || min)));
                        }}
                        className="h-10 w-20 border-x text-center text-sm font-bold outline-none"
                      />
                      <button
                        type="button"
                        className="flex h-10 w-10 items-center justify-center hover:bg-slate-50 disabled:opacity-40"
                        disabled={effectiveQuantity >= maxBoxes}
                        onClick={() => setQuantity(Math.min(maxBoxes, effectiveQuantity + 1))}
                        aria-label="Adedi artır"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3"><span className="text-sm text-slate-600">Toplam Tutar · {effectiveQuantity * pack} adet</span><strong className="text-xl font-black tabular-nums sm:text-2xl">{formatProductPrice(boxTotal)}</strong></div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Button
                      type="button"
                      disabled={maxBoxes < min || busy}
                      className={added?"min-h-12 bg-green-600 text-white hover:bg-green-700 transition-colors":"min-h-12 bg-blue-600 text-white hover:bg-blue-700 transition-colors"}
                      onClick={async () => {
                        if (isSupplier) {
                          if (busy) return;
                          setBusy(true);
                          try {
                            await apiRequest("POST", "/api/marketplace/cart", { productId: product.marketplace_product_id, boxes: effectiveQuantity, deliveryMode: "direct" });
                            refreshB2BCart();
                            await queryClient.invalidateQueries({ queryKey: ["/api/marketplace/cart"] });
                            setAdded(true);
                            trackMetaEvent("AddToCart",{
                              content_ids:[String(product.id)],content_type:"product",currency:"TRY",
                              contents:[{id:String(product.id),quantity:effectiveQuantity}],
                              ...(Number(product.price)>0?{value:Number(product.price)*effectiveQuantity}:{})
                            });
                            toast({title:"Siparişlere eklendi",productImage:image,description:product.name + " · " + effectiveQuantity + " koli"});
                          } catch (error) {
                            toast({title:"Siparişlere eklenemedi",description:error instanceof Error ? error.message : "Lütfen tekrar deneyin.",variant:"destructive"});
                          } finally { setBusy(false); }
                          return;
                        }
                        addB2BCartItem({
                          productId: String(product.id),
                          sku: String(product.sku || ""),
                          name: String(product.name || "Ürün"),
                          image: image || null,
                          price: Number(product.price || 0),
                          quantity: effectiveQuantity,
                          minOrderQty: min,
                          unitsPerBox: pack,
                          stock, allowBackorder: product.allow_backorder===true,
                        });
                        setAdded(true);
                        trackMetaEvent("AddToCart",{
                          content_ids:[String(product.id)],content_type:"product",currency:"TRY",
                          contents:[{id:String(product.id),quantity:effectiveQuantity}],
                          ...(Number(product.price)>0?{value:Number(product.price)*effectiveQuantity}:{})
                        });
                        toast({
                          title: "Siparişlere eklendi",
                          productImage: image,
                          description: `${product.name || "Ürün"} · ${effectiveQuantity} koli · ${effectiveQuantity * pack} adet`,
                        });
                      }}
                    >
                      <ShoppingBag className="mr-2 h-4 w-4" />
                      {added ? "Siparişlere Eklendi" : "Siparişlere Ekle"}
                    </Button>
                    <Button asChild disabled={maxBoxes < min} variant="outline" className="min-h-12">
                      <Link href={isSupplier ? "/siparislerim" : `/odeme?productId=${encodeURIComponent(String(product.id))}&qty=${effectiveQuantity}`}>
                        <CreditCard className="mr-2 h-4 w-4" />
                        {isSupplier ? "Siparişlerim" : "Hemen Öde"}
                      </Link>
                    </Button>
                  </div>
                </div>
                {maxBoxes < min ? (
                  <div className="mt-3 text-xs font-medium text-rose-600">
                    Tam koli siparişi için yeterli stok bulunmuyor.
                  </div>
                ) : (
                  <div className="mt-3 text-xs text-slate-500">
                    Seçili sipariş: {effectiveQuantity} koli × {pack} adet = {effectiveQuantity * pack} adet ·
                    Toplam {boxTotal.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺
                  </div>
                )}
              </div>
            ) : null}

            <div className="mt-5 flex items-center gap-2 rounded-xl border bg-slate-50 p-4 text-sm text-slate-600">
              <Truck className="h-5 w-5 text-slate-700" />
              {cannotOrder
                ? "Bu ürün şu anda siparişe kapalıdır. Stok hakkında destek talebi oluşturabilirsiniz."
                : isSupplier
                ? "Tedarikçi siparişiniz satıcı onayı beklemek üzere oluşturulur. Online ödeme henüz aktif değildir."
                : loggedIn
                ? "Havale/EFT ile ödemelerde %4 ek iskonto alabilirsiniz."
                : "Sipariş ve sevkiyat seçenekleri giriş yaptıktan sonra aktif olur."}
            </div>
          </section>
        </div>

        <section aria-labelledby="new-arrivals-heading" className="mt-10 sm:mt-12">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="new-arrivals-heading" className="text-xl font-black text-slate-950 sm:text-2xl">Yeni Gelen Ürünler</h2>
              <p className="mt-1 text-sm text-slate-500">Kataloğumuza en son eklenen ürünleri keşfedin.</p>
            </div>
            <div className="flex items-center gap-2">
              <Link href="/" className="mr-1 text-sm font-semibold text-amber-800 hover:underline">Tüm ürünler</Link>
              <button type="button" aria-label="Ürünlerde sola kaydır"
                onClick={() => arrivalsRailRef.current?.scrollBy({left:-(arrivalsRailRef.current?.firstElementChild?.getBoundingClientRect().width ?? 225)-8,behavior:"smooth"})}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50">
                <ChevronLeft className="h-5 w-5"/>
              </button>
              <button type="button" aria-label="Ürünlerde sağa kaydır"
                onClick={() => arrivalsRailRef.current?.scrollBy({left:(arrivalsRailRef.current?.firstElementChild?.getBoundingClientRect().width ?? 225)+8,behavior:"smooth"})}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50">
                <ChevronRight className="h-5 w-5"/>
              </button>
            </div>
          </div>
          {(loadingOwn || loadingSuppliers) && newArrivals.length === 0 ? (
            <div className="rounded-2xl border bg-white px-5 py-8 text-sm text-slate-500">Yeni ürünler yükleniyor…</div>
          ) : newArrivals.length ? (
            <div ref={arrivalsRailRef} role="region" tabIndex={0} aria-label="Yeni gelen ürünler, sağa sola kaydırılabilir"
              className="flex w-full min-w-0 snap-x snap-mandatory items-stretch gap-2 overflow-x-auto overscroll-x-contain pb-4 [-webkit-overflow-scrolling:touch]">
              {newArrivals.map(item => (
                <div key={String(item.id)} className="w-[calc((100%-8px)/2)] min-w-0 shrink-0 snap-start sm:w-[calc((100%-16px)/3)] lg:w-[calc((100%-24px)/4)] xl:w-[calc((100%-32px)/5)]">
                  <B2BProductCard product={item} loggedIn={loggedIn}/>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border bg-white px-5 py-8 text-sm text-slate-500">Şu anda gösterilecek yeni ürün bulunmuyor.</div>
          )}
        </section>
      </main>
      <B2BFooter />
    </div>
  );
}

function Info({ icon, label, value, amber = false }: { icon: ReactNode; label: string; value: string; amber?: boolean }) {
  return (
    <div className={`flex min-w-0 items-center gap-2 rounded-xl p-3 sm:gap-4 sm:p-4 ${amber ? "bg-amber-50 text-amber-800" : "bg-blue-50 text-blue-800"}`}>
      <div className="shrink-0" aria-hidden="true">{icon}</div>
      <div className="min-w-0 break-words border-l border-current/20 pl-2 sm:pl-4">
        <div className="text-xs">{label}</div>
        <b className="block text-base text-slate-950 sm:text-xl">{value}</b>
      </div>
    </div>
  );
}
