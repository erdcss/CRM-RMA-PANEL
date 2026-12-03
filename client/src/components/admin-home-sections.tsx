import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Zap, Repeat2, Coins, Tag, Pencil, Check, X, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {brandNameKey,cleanBrandName,renameHomeBrand,removeHomeBrand,catalogBrandCounts} from "@/lib/home-brand-edit";
import { findCampaignProducts, type CampaignProductOption } from "@/lib/campaign-product-picker";

export type HomeSectionId = "actions" | "flash" | "special" | "reorder" | "videos" | "bestsellers" | "brands";
export type QuickActionId = 'scan'|'orders'|'ledger'|'campaigns';
export type HomeSection = {
  id: HomeSectionId; title: string; enabled: boolean;
  productIds: string[]; brands: string[]; brandImageIds?: Record<string,string>; actionImageIds?: Partial<Record<QuickActionId,string>>; reorderBannerImageId?: string; flashBannerImageId?: string;
};
export type HomeHeader = { enabled: boolean; tagline: string };
const quickActionIcons = [{id:'scan',label:'Hızlı Sipariş',Icon:Zap},{id:'orders',label:'Tekrar Sipariş',Icon:Repeat2},{id:'ledger',label:'Cari Hesap',Icon:Coins},{id:'campaigns',label:'Kampanyalar',Icon:Tag}] as const;
const definitions: Array<{id: HomeSectionId; title: string; description: string}> = [
  {id:"actions",title:"Hızlı İşlemler",description:"Barkodla hızlı sipariş, tekrar sipariş, Defterim ve kampanyalara erişim"},
  {id:"flash",title:"Flash Ürünler",description:"Dört hızlı işlemden sonra, Sana Özel Fırsatlar'dan önce gösterilir. Ürünler ve sayaç Kampanyalar → Süreli Kampanyalar bölümünden otomatik gelir."},
  {id:"special",title:"Sana Özel Fırsatlar",description:"Özel vitrin ürünlerini seçin; seçim yoksa yalnızca gerçek indirimli ve stoklu ürünler kullanılır"},
  {id:"reorder",title:"Hızlı Tekrar Sipariş",description:"Giriş yapmış müşterileri önceki siparişlerine yönlendirir"},
  {id:"videos",title:"Video ile Keşfet",description:"Mevcut onaylı Reels videolarını gösterir; içerikleri Reels yönetiminden düzenleyin"},
  {id:"bestsellers",title:"Çok Satanlar",description:"Yalnızca gerçek tamamlanmış siparişler üzerinden otomatik sıralanır"},
  {id:"brands",title:"Markalar",description:"İsterseniz belirli markaları sabitleyin; boşsa katalogdaki markalar kullanılır"},
];
export const DEFAULT_HOME_SECTIONS: HomeSection[] = definitions.map(d=>({
  id:d.id,title:d.title,enabled:true,productIds:[],brands:[],
}));

export function AdminHomeSections({
  sections, onChange, header, onHeaderChange, products, uploadBrandLogo, uploadActionIcon, removeActionIcon, uploadReorderBanner, uploadFlashBanner,
  refreshAnimationImageId,uploadRefreshGif,removeRefreshGif,uploading,productsLoading=false,productsError=false,onRetryProducts
}:{
  sections: HomeSection[];
  onChange: (next: HomeSection[])=>void;
  header: HomeHeader;
  onHeaderChange: (next: HomeHeader)=>void;
  products: CampaignProductOption[];
  uploadBrandLogo: (file: File, onReady: (imageId:string)=>void)=>void;
  uploadActionIcon: (slot:QuickActionId,file:File)=>void;
  removeActionIcon: (slot:QuickActionId)=>void;
  uploadReorderBanner: (file:File)=>void;
  uploadFlashBanner: (file:File)=>void;
  refreshAnimationImageId: string;
  uploadRefreshGif: (file:File)=>void;
  removeRefreshGif: ()=>void;
  uploading: boolean;
  productsLoading?:boolean;
  productsError?:boolean;
  onRetryProducts?:()=>void;
}) {
  const [search,setSearch]=useState("");
  const [brandEntry,setBrandEntry]=useState("");
  const [brandEdit,setBrandEdit]=useState<{original:string;name:string}|null>(null);
  const [brandError,setBrandError]=useState("");
  const commitBrandEdit=(section:HomeSection)=>{
    if(!brandEdit||uploading)return;
    try{update(section.id,renameHomeBrand(section,brandEdit.original,brandEdit.name));setBrandEdit(null);setBrandError("");}
    catch(e){setBrandError((e as Error).message);}
  };
  const brandOptions=useMemo(()=>catalogBrandCounts(products),[products]);
  const brandCounts=useMemo(()=>new Map(brandOptions.map(brand=>[brand.key,brand.count])),[brandOptions]);
  const matchingBrands=useMemo(()=>brandOptions.filter(brand=>brand.key.includes(brandNameKey(brandEntry))),[brandOptions,brandEntry]);
  const addBrand=(section:HomeSection,value:string)=>{
    const clean=cleanBrandName(value);
    if(uploading||brandEdit||section.brands.length>=24||!clean||clean.length>64)return;
    if(section.brands.some(x=>brandNameKey(x)===brandNameKey(clean))){setBrandError("Bu marka zaten listede bulunuyor.");return;}
    update(section.id,{brands:[...section.brands,clean].slice(0,24)});
    setBrandEntry("");setBrandError("");
  };
  const update=(id:HomeSectionId,patch:Partial<HomeSection>)=>
    onChange(sections.map(section=>section.id===id?{...section,...patch}:section));
  // Actions + Flash + Special are one movable block; their relative order is fixed.
  const fixedIds:HomeSectionId[]=['actions','flash','special'];
  const blocks=sections.filter(s=>s.id!=='flash'&&s.id!=='special').map(s=>
    s.id==='actions'?fixedIds.flatMap(id=>sections.filter(item=>item.id===id)):[s]);
  const move=(id:HomeSectionId,offset:number)=>{
    const at=blocks.findIndex(block=>block[0]?.id===id);
    const to=at+offset;if(at<0||to<0||to>=blocks.length)return;
    const next=[...blocks];[next[to],next[at]]=[next[at],next[to]];onChange(next.flat());
  };
  return <div className="space-y-5 p-5">
    <div className="rounded-xl border border-amber-400/30 bg-amber-50/60 p-4">
      <label className="flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" checked={header.enabled}
          onChange={e=>onHeaderChange({...header,enabled:e.target.checked})}/>
        Çalışkan B2B logolu üst alanı göster
      </label>
      <p className="mt-2 text-xs text-muted-foreground">
        Mobil üst header logosunu ve sloganını Ayarlar → Marka & Görseller →
        Uygulama Üst Header Bölümü alanından düzenleyin.
        Buradaki anahtar yalnızca üst alanın görünürlüğünü yönetir.
      </p>
    </div>
    <p className="text-xs text-muted-foreground">
      Bölümleri açıp kapatın, başlıklarını değiştirin veya oklarla sıralayın.
      Kaydedilince mobil uygulama ayarları yeniden açılışta veya ana sayfaya dönüldüğünde güncellenir.
      Boş kampanya, video, özel fırsat ve satış verisi olan bölümler boş kart göstermeden gizlenir.
    </p>
    <div className="rounded-xl border border-amber-400/30 bg-background p-4 space-y-3">
      <h3 className="text-sm font-semibold">Yenileme Animasyonu (GIF)</h3>
      <p className="text-xs text-muted-foreground">Mobil ana sayfada aşağı çekerek yenilerken, header ve kategoriler sabit kalır. Bu alana yüklenen Çalışkan B2B GIF animasyonu standart yükleme simgesinin yerine oynatılır. GIF yüklenmezse uygulamanın kendi animasyonlu Çalışkan B2B yazısı kullanılır.</p>
      {refreshAnimationImageId ? (
        <div className="flex items-center gap-4">
          <div className="h-20 w-36 rounded-lg border bg-[#181818] flex items-center justify-center overflow-hidden">
            <img src={`/api/public/homepage/media/${refreshAnimationImageId}`} alt="Yenileme animasyonu önizlemesi" className="h-full w-full object-contain" />
          </div>
          <Button type="button" variant="outline" disabled={uploading} onClick={removeRefreshGif}>GIF'i Kaldır</Button>
        </div>
      ) : <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">Varsayılan Çalışkan B2B animasyonu etkin</div>}
      <label className="inline-flex cursor-pointer rounded-md bg-[#FFCD00] px-4 py-2 text-sm font-semibold text-black">
        {uploading ? "Yükleniyor…" : refreshAnimationImageId ? "GIF'i Değiştir" : "GIF Yükle"}
        <input type="file" accept="image/gif,.gif" className="hidden" disabled={uploading} onChange={event=>{
          const file=event.target.files?.[0];
          if(file&&file.type==="image/gif")uploadRefreshGif(file);
          event.target.value="";
        }}/>
      </label>
      <p className="text-xs text-muted-foreground">Önerilen ölçü: 360 × 120 px. Dosya türü GIF, en fazla 3 MB. Kaydedildiğinde mobil uygulama ana sayfa ayarlarına yansır.</p>
    </div>
    {sections.map(section=>{
      const def=definitions.find(d=>d.id===section.id);
      const blockIndex=blocks.findIndex(block=>block[0]?.id===section.id);
      return <div className="rounded-xl border bg-background p-4 space-y-3" key={section.id}>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex flex-1 items-center gap-2 font-bold">
            <input type="checkbox" checked={section.enabled}
              onChange={e=>update(section.id,{enabled:e.target.checked})}/>
            {def?.title||section.title}
          </label>
          <Button size="icon" variant="outline" type="button" aria-label={section.title+" yukarı"}
            disabled={blockIndex<=0} onClick={()=>move(section.id,-1)}><ArrowUp className="h-4 w-4"/></Button>
          <Button size="icon" variant="outline" type="button" aria-label={section.title+" aşağı"}
            disabled={blockIndex<0||blockIndex===blocks.length-1} onClick={()=>move(section.id,1)}><ArrowDown className="h-4 w-4"/></Button>
        </div>
        <p className="text-xs text-muted-foreground">{def?.description}</p>
        {section.id!=="actions"&&<label className="block max-w-lg text-xs font-semibold">Mobil başlık
          <Input className="mt-1" maxLength={70} value={section.title}
            onChange={e=>update(section.id,{title:e.target.value})}/>
        </label>}
        {section.id==="actions"&&<div className="space-y-2">
          <p className="text-xs text-muted-foreground">Dört kart tek satırdadır. Görseller yüklenince otomatik yayımlanır. Şeffaf PNG önerilir (256 × 256 px).</p>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {quickActionIcons.map(({id,label,Icon})=><div key={id} className="rounded-xl border p-2 space-y-2">
              <div className="flex h-14 items-center justify-center rounded-lg bg-[#1B1B1D]">
                {section.actionImageIds?.[id]?<img src={`/api/public/homepage/media/${section.actionImageIds[id]}`} alt={label+" simgesi"} className="h-10 w-10 object-contain"/>:<Icon className="h-7 w-7 text-[#FFCD00]"/>}
              </div>
              <p className="text-xs font-semibold">{label}</p>
              <label className="block cursor-pointer rounded-md border px-2 py-1.5 text-center text-xs font-medium">
                {uploading?"İşleniyor…":section.actionImageIds?.[id]?"Görseli değiştir":"Görsel yükle"}
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" disabled={uploading} onChange={event=>{
                  const file=event.target.files?.[0];
                  if(file)uploadActionIcon(id,file);
                  event.target.value="";
                }}/>
              </label>
              {section.actionImageIds?.[id]&&<Button type="button" variant="ghost" size="sm" className="w-full" disabled={uploading} onClick={()=>removeActionIcon(id)}>Kaldır</Button>}
            </div>)}
          </div>
        </div>}
        {section.id==="flash"&&<div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs font-semibold">Flash Ürünler başlık görseli</p>
          <div className="flex h-16 w-64 max-w-full items-center justify-center overflow-hidden rounded-md bg-[#171717]">
            {section.flashBannerImageId?<img src={`/api/public/homepage/media/${section.flashBannerImageId}`} alt="Flash Ürünler başlık görseli" className="h-full w-full object-contain"/>:
              <span className="text-sm text-[#FFCD00]">Flash Ürünler · Sınırlı stok</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer rounded-md border px-3 py-2 text-xs font-medium">
              {uploading?"Yükleniyor…":section.flashBannerImageId?"Görseli değiştir":"Görsel yükle"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={uploading} onChange={event=>{
                const file=event.target.files?.[0];if(file)uploadFlashBanner(file);event.target.value="";
              }}/>
            </label>
            {section.flashBannerImageId&&<Button type="button" variant="ghost" size="sm" disabled={uploading} onClick={()=>update(section.id,{flashBannerImageId:undefined})}>Görseli kaldır</Button>}
          </div>
          <p className="text-xs text-muted-foreground">Önerilen: 480 × 120 px (4:1), en fazla 3 MB. Görsel yalnızca başlık alanında görünür; sayaç, ürünler ve fiyatlar canlı kampanya verileridir. Yayımlamak için değişiklikleri kaydedin.</p>
        </div>}
        {section.id==="reorder"&&<div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs font-semibold">İnce yatay banner görseli</p>
          <div className="w-full overflow-hidden rounded-md bg-[#1B1B1D]" style={section.reorderBannerImageId ? undefined : {aspectRatio:"12 / 1"}}>
            {section.reorderBannerImageId ? <img src={`/api/public/homepage/media/${section.reorderBannerImageId}`} alt="Hızlı tekrar sipariş banner önizlemesi" className="block w-full h-auto"/> : <div className="flex h-full items-center justify-center px-2 text-xs text-[#FFCD00]">Varsayılan hızlı tekrar sipariş bannerı</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer rounded-md border px-3 py-2 text-xs font-medium">
              {uploading?"Yükleniyor…":section.reorderBannerImageId?"Görseli değiştir":"Banner görseli yükle"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={uploading} onChange={event=>{
                const file=event.target.files?.[0]; if(file)uploadReorderBanner(file); event.target.value="";
              }}/>
            </label>
            {section.reorderBannerImageId&&<Button type="button" variant="ghost" size="sm" disabled={uploading} onClick={()=>update(section.id,{reorderBannerImageId:undefined})}>Görseli kaldır</Button>}
          </div>
          <p className="text-xs text-muted-foreground">Önerilen ölçü: 1440 × 120 px (12:1), en fazla 3 MB. Bannerın tamamı Siparişlerim sayfasına yönlendirir. Yayımlamak için değişiklikleri kaydedin.</p>
        </div>}
        {section.id==="special"&&<div className="space-y-2">
          <label className="block text-xs font-bold">Vitrin ürünleri (en fazla 24)
            <Input className="mt-1" placeholder="Ürün adı veya stok koduyla ara (min. 2 harf)"
              value={search} onChange={e=>setSearch(e.target.value)}/>
          </label>
          {findCampaignProducts(products,search,section.productIds,12).map(product=>
            <button key={String(product.id)} type="button"
              className="mr-1 rounded-md border px-3 py-2 text-left text-xs hover:bg-amber-50"
              onClick={()=>update(section.id,{productIds:[...section.productIds,String(product.id)].slice(0,24)})}>
              <Plus className="mr-1 inline h-3 w-3"/>{product.name} {product.sku?"· "+product.sku:""}
            </button>)}
          <div className="flex flex-wrap gap-2">
            {section.productIds.map(id=>{
              const product=products.find(p=>String(p.id)===id);
              return <span key={id} className="inline-flex items-center gap-2 rounded-full border bg-muted/30 px-3 py-1.5 text-xs">
                {product?.name||"Ürün #"+id}
                <button type="button" aria-label={"Ürünü kaldır "+id}
                  onClick={()=>update(section.id,{productIds:section.productIds.filter(x=>x!==id)})}>
                  <Trash2 className="h-3 w-3"/>
                </button>
              </span>;
            })}
          </div>
        </div>}
        {section.id==="brands"&&<div className="space-y-2">
          <div className="space-y-2">
            <label htmlFor="homepage-brand-search" className="block text-xs font-bold">Gösterilecek markalar (boşsa katalogdaki markalar)</label>
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/>
                <Input id="homepage-brand-search" className="pl-9" value={brandEntry} maxLength={64} placeholder="Marka ara veya yaz" disabled={uploading||!!brandEdit} onChange={e=>{setBrandEntry(e.target.value);setBrandError("");}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addBrand(section,brandEntry);}}}/>
              </div>
              <Button type="button" variant="outline" disabled={uploading||!!brandEdit||!brandEntry.trim()||section.brands.length>=24} onClick={()=>addBrand(section,brandEntry)}>Ekle</Button>
            </div>
            <div className="overflow-hidden rounded-xl border border-border bg-background">
              <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground"><span>Katalog markaları · {productsLoading||productsError?"—":matchingBrands.length} marka</span><span>{section.brands.length}/24 seçili</span></div>
              {productsLoading?<p className="p-3 text-xs text-muted-foreground">Markalar yükleniyor...</p>:productsError?<div role="alert" className="flex items-center justify-between gap-2 p-3 text-xs text-destructive">Ürün sayıları alınamadı.<Button type="button" size="sm" variant="outline" onClick={onRetryProducts}>Tekrar dene</Button></div>:matchingBrands.length?<div className="max-h-64 overflow-y-auto overscroll-contain divide-y divide-border" role="region" aria-label="Katalog markaları">
                {matchingBrands.map(brand=>{const selected=section.brands.some(name=>brandNameKey(name)===brand.key);return <button key={brand.key} type="button" disabled={uploading||!!brandEdit||selected||section.brands.length>=24} onClick={()=>addBrand(section,brand.name)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-amber-50/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 disabled:cursor-default disabled:hover:bg-transparent"><span className="min-w-0 flex-1 break-words font-semibold">{brand.name}</span><span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs tabular-nums text-muted-foreground">{brand.count.toLocaleString("tr-TR")} ürün</span><span className={"inline-flex w-16 shrink-0 items-center justify-end gap-1 text-xs font-semibold "+(selected?"text-emerald-600":"text-amber-700")}>{selected?<><Check className="h-3.5 w-3.5"/> Seçili</>:<><Plus className="h-3.5 w-3.5"/> Ekle</>}</span></button>;})}
              </div>:<p className="p-3 text-xs text-muted-foreground">Marka bulunamadı. İsterseniz yeni bir marka adı yazıp Ekle'ye basabilirsiniz.</p>}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Düzenle ile marka adını değiştirebilir veya mevcut logoyu yenileyebilirsiniz. Ürünlerin marka kayıtları değişmez. Yayınlamak için üstte Değişiklikleri Kaydet butonunu kullanın.</p>
          {brandError&&<p role="alert" className="text-xs font-semibold text-red-600">{brandError}</p>}
          {brandEdit&&<div className="flex flex-wrap items-end gap-2 rounded-xl border border-amber-300 bg-amber-50/50 p-3"><label className="min-w-[180px] flex-1 text-xs font-bold">Marka adı<Input className="mt-1" autoFocus maxLength={64} value={brandEdit.name} disabled={uploading} onChange={e=>{setBrandEdit({...brandEdit,name:e.target.value});setBrandError("");}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();commitBrandEdit(section);}if(e.key==="Escape"){e.preventDefault();setBrandEdit(null);setBrandError("");}}}/></label><Button type="button" disabled={uploading||!brandEdit.name.trim()} onClick={()=>commitBrandEdit(section)}><Check className="mr-1 h-4 w-4"/> Onayla</Button><Button type="button" variant="outline" disabled={uploading} onClick={()=>{setBrandEdit(null);setBrandError("");}}><X className="mr-1 h-4 w-4"/> Vazgeç</Button></div>}
          <div className="flex flex-wrap gap-2">
            {section.brands.map(brand=>
              <span key={brand} className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs">
                {section.brandImageIds?.[brand]
                  ? <img src={`/api/public/homepage/media/${section.brandImageIds[brand]}`}
                      alt={brand+" logosu"} className="h-8 w-16 object-contain"/>
                  : null}
                <span className="max-w-[160px] break-words font-semibold">{brand}</span><span className="shrink-0 rounded-md bg-muted px-1.5 py-1 text-[10px] tabular-nums text-muted-foreground">{productsLoading||productsError?"—":(brandCounts.get(brandNameKey(brand))||0).toLocaleString("tr-TR")} ürün</span>
                <button type="button" disabled={uploading||!!brandEdit} aria-label={brand+" düzenle"} onClick={()=>{setBrandEdit({original:brand,name:brand});setBrandError("");}} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-bold disabled:opacity-40"><Pencil className="h-3 w-3"/> Düzenle</button>
                <label className="cursor-pointer rounded-lg bg-amber-100 px-2 py-1 font-bold text-amber-950">
                  {section.brandImageIds?.[brand]?"Logo değiştir":"Logo yükle"}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
                    disabled={uploading||!!brandEdit} onChange={event=>{
                      const file=event.target.files?.[0];
                      if(file)uploadBrandLogo(file,id=>update(section.id,{
                        brandImageIds:{...(section.brandImageIds||{}),[brand]:id}
                      }));
                      event.target.value="";
                    }}/>
                </label>
                <button type="button" disabled={uploading||!!brandEdit} aria-label={brand+" kaldır"}
                  onClick={()=>{update(section.id,removeHomeBrand(section,brand));setBrandError("");}}>
                  <Trash2 className="h-3 w-3"/>
                </button>
              </span>)}
          </div>
        </div>}
      </div>;
    })}
  </div>;
}
