import { Link } from "wouter";
import {memo,useRef,useState} from "react";
import {toast} from "@/hooks/use-toast";
import {quickAddB2BOrder} from "@/lib/b2b-quick-order";
import {trackMetaEvent} from "@/lib/meta-pixel";
import { B2BNewArrivalBadge } from "@/components/b2b-new-arrival-badge";
import { B2BTimedOffer } from "@/components/b2b-timed-offer";
import { BadgeCheck, Ban, Package, PackageX, ShoppingBag, ShoppingCart, Loader2 } from "lucide-react";
import { type UnifiedB2BProduct, unifiedProductHref } from "@/lib/b2b-marketplace-products";

export const B2BProductCard = memo(function B2BProductCard({
  product,
  loggedIn,
  showPrice = true,
  quickOrder = false,
  dense = false,
}: {
  product: UnifiedB2BProduct;
  loggedIn: boolean;
  showPrice?: boolean;
  quickOrder?: boolean;
  /** Narrow rows: box details without icons, so "12 adet" stays on one line. */
  dense?: boolean;
}) {
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const add=async()=>{
    if(inFlight.current||!loggedIn)return;
    inFlight.current=true;setBusy(true);
    try{
      const item=await quickAddB2BOrder(product);
      toast({title:"Siparişlere eklendi",productImage:item.image,description:item.name+" · "+item.quantity+" koli · "+(item.quantity*item.pack)+" adet",className:"border-emerald-300 bg-white text-slate-950",duration:3000});
      try{trackMetaEvent("AddToCart",{content_ids:[item.id],content_type:"product",currency:"TRY",contents:[{id:item.id,quantity:item.quantity}],value:item.price*item.pack*item.quantity});}catch{/* Analytics never changes cart outcome. */}
    }catch(error){toast({title:"Siparişlere eklenemedi",description:error instanceof Error?error.message:"Lütfen tekrar deneyin.",variant:"destructive"});}
    finally{inFlight.current=false;setBusy(false);}
  };
  const image = product.image_data || product.image_url || (Array.isArray(product.images) ? product.images[0] : null);
  const visiblePrice = showPrice && loggedIn && product.price !== null && product.price !== undefined;
  const hasCampaign = visiblePrice && product.original_price != null && Number(product.original_price) > Number(product.price);
  const formatPrice = (value: unknown) => Number(value).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
  const pack = Math.max(1, Number(product.units_per_box) || 1);
  const minBoxes = Math.max(1, Number(product.min_order_qty) || 1);
  const stock = Math.max(0, Number(product.stock) || 0);
  const soldOut = stock === 0;
  const cannotOrder = loggedIn && product.allow_backorder !== true && stock < pack * minBoxes;
  // Company-owned products have no seller_name in the catalog response.
  // Supplier names always come from their verified marketplace listing.
  const sellerName = product.marketplace || product.seller_slug
    ? product.seller_name
    : "ÇALIŞKAN";

  return (
    <div className={quickOrder?"group flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:border-amber-300 hover:shadow-md sm:rounded-2xl":"h-full min-w-0"}>
    <Link
      href={unifiedProductHref(product)}
      aria-label={`${product.name || "Ürün"}${cannotOrder ? soldOut ? " - Stoklar tükenmiştir" : " - Sipariş için yeterli stok yok" : ""}`}
      className={quickOrder?"block min-w-0 flex-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400":`group block h-full min-w-0 overflow-hidden rounded-xl border bg-white shadow-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-amber-400/40 sm:rounded-2xl ${
        cannotOrder ? "border-slate-200 hover:border-rose-200" : "border-slate-200 hover:border-amber-300 hover:shadow-md"
      }`}
    >
      <article className="flex h-full min-w-0 flex-col">
        <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-slate-50">
          <B2BNewArrivalBadge createdAt={product.created_at} size="card" />
          <div className={`flex h-full w-full items-center justify-center ${
            cannotOrder ? "opacity-50 grayscale-[40%]" : ""
          }`}>
            {image ? (
              <img src={image} alt={product.name || "Ürün"} loading="lazy" decoding="async"
                className={`h-full w-full object-contain p-2 transition-transform duration-200 sm:p-3 ${!cannotOrder ? "group-hover:scale-[1.02]" : ""}`} />
            ) : (
              <Package className="h-12 w-12 text-slate-300" />
            )}
          </div>
          {cannotOrder ? (
            <div className="absolute inset-x-2 top-1/2 flex -translate-y-1/2 items-center justify-center gap-2 rounded-full border border-white/90 bg-gradient-to-r from-red-600 to-red-700 px-2 py-2.5 text-center text-[11px] font-extrabold tracking-wide text-white shadow-md sm:inset-x-3 sm:gap-2.5 sm:py-3 sm:text-sm"
              role="status">
              <Ban className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" aria-hidden="true"/>
              <span>{soldOut ? "STOKTA YOK" : "STOK YETERSİZ"}</span>
            </div>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-col p-2 sm:p-3">
          <div className="truncate text-[10px] text-slate-400 sm:text-[11px]">{product.sku || "STOK"}</div>
          <h3 className="mt-1 min-w-0 break-words whitespace-normal text-xs font-medium leading-[18px] sm:text-sm sm:leading-5">{product.name || "Ürün"}</h3>
          {sellerName ? (
            <p className={`mt-1 flex min-w-0 items-center gap-1 text-[10px] sm:text-[11px] ${cannotOrder ? "text-slate-400" : "text-slate-600"}`} aria-label={"Satıcı: " + sellerName}>
              <BadgeCheck className={`h-3.5 w-3.5 shrink-0 ${cannotOrder ? "text-slate-400" : "text-green-600"}`} />
              <span className="truncate">{sellerName}</span>
            </p>
          ) : null}
          <div className={`mt-2 min-w-0 break-words text-xs font-semibold leading-5 sm:mt-3 sm:text-sm ${cannotOrder ? "text-slate-400" : "text-slate-700"}`}>
            {visiblePrice ? (hasCampaign ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[11px] font-normal text-slate-400 line-through sm:text-xs">{formatPrice(product.original_price)}</span>
                <strong className={`text-base font-black sm:text-lg ${cannotOrder ? "text-slate-400" : "text-red-600"}`}>{formatPrice(product.price)}</strong>
                <span className="inline-flex shrink-0 whitespace-nowrap rounded-md bg-gradient-to-r from-green-700 to-green-600 px-1.5 py-0.5 text-[10px] font-bold leading-4 text-white shadow-sm sm:text-[11px]">+KDV dahil</span>
                <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-extrabold text-red-700">KAMPANYA</span>
              </div>
            ) : (<div className="flex flex-wrap items-center gap-1.5"><span>{formatPrice(product.price)}</span><span className="inline-flex shrink-0 whitespace-nowrap rounded-md bg-gradient-to-r from-green-700 to-green-600 px-1.5 py-0.5 text-[10px] font-bold leading-4 text-white shadow-sm sm:text-[11px]">+KDV dahil</span></div>)) : showPrice ? "Fiyat için giriş yapın" : "Fiyat bilgisi gizli"}
          </div>
          {product.timed_campaign_end_at ? <B2BTimedOffer compact endAt={product.timed_campaign_end_at} title={product.timed_campaign_title} stock={loggedIn ? product.stock : null} unitsPerBox={product.units_per_box}/> : null}
          {cannotOrder ? (
            <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-rose-50 px-2 py-2 text-[10px] font-semibold text-red-800 sm:mt-3 sm:text-xs">
              <PackageX className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true"/>
              <span>{soldOut ? "Stoklar tükenmiştir." : "Sipariş için yeterli stok yok."}</span>
            </div>
          ) : null}
          <div className="mt-auto grid min-w-0 grid-cols-2 gap-1 pt-2 text-[10px] leading-snug sm:gap-2 sm:pt-3 sm:text-[11px]">
            <div className={`flex min-w-0 items-center gap-1 rounded-lg p-1.5 sm:gap-2 sm:p-2 ${cannotOrder ? "bg-slate-100 text-slate-400" : "bg-blue-50 text-blue-800"}`}>
              {dense ? null : <Package aria-hidden="true" className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />}
              <div className={`min-w-0 break-words ${dense ? "px-0.5" : "border-l border-current/20 pl-1 sm:pl-2"}`}><span>Koli içi</span><br /><b className="text-[11px] sm:text-xs">{pack} adet</b></div>
            </div>
            <div className={`flex min-w-0 items-center gap-1 rounded-lg p-1.5 sm:gap-2 sm:p-2 ${cannotOrder ? "bg-slate-100 text-slate-400" : "bg-amber-50 text-amber-800"}`}>
              {dense ? null : <ShoppingCart aria-hidden="true" className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />}
              <div className={`min-w-0 break-words ${dense ? "px-0.5" : "border-l border-current/20 pl-1 sm:pl-2"}`}><span>Min. alım</span><br /><b className="text-[11px] sm:text-xs">{minBoxes} koli</b></div>
            </div>
          </div>
        </div>
      </article>
    </Link>
    {quickOrder&&<div className="grid grid-rows-[1fr] opacity-100 transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:grid-rows-[0fr] [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:grid-rows-[1fr] [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within:grid-rows-[1fr] [@media(hover:hover)_and_(pointer:fine)]:group-focus-within:opacity-100">
      <div className="min-h-0 overflow-hidden"><div className="px-2 pb-2 sm:px-3 sm:pb-3">{loggedIn?<button type="button" disabled={busy||cannotOrder||!visiblePrice||!(Number(product.price)>0)} onClick={()=>void add()} aria-label={(product.name||"Ürün")+" siparişlere ekle"} className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#ffcc00] px-2 py-2 text-center text-[11px] font-extrabold text-slate-950 transition-colors hover:bg-[#efbc00] focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 sm:text-xs">{busy?<Loader2 className="h-4 w-4 shrink-0 animate-spin"/>:<ShoppingBag className="h-4 w-4 shrink-0"/>}{busy?"Ekleniyor…":cannotOrder?"Stok yetersiz":"Siparişlere Ekle"}</button>:<Link href="/uye-girisi" className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#ffcc00] px-2 py-2 text-center text-[11px] font-extrabold text-slate-950 hover:bg-[#efbc00] sm:text-xs"><ShoppingBag className="h-4 w-4 shrink-0"/> Sipariş için giriş yapın</Link>}</div></div>
    </div>}
    </div>
  );
});
