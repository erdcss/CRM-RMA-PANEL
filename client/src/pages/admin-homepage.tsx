import { MOBILE_SLIDER_BANNER_PURPOSE, isExactMobileSliderBannerSize, mobileSliderBannerSizeError, SLIDER_BANNER_PURPOSE, isExactSliderBannerSize, sliderBannerSizeError } from "@shared/b2b-slider-banner";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronRight, PanelsTopLeft, Plus, Save, Trash2 } from "lucide-react";
import { Link } from "wouter";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { type HomeSubcategory } from "@/components/admin-subcategory-drawer";
import { AdminRoundBottomBanner, DEFAULT_ROUND_BOTTOM_BANNER, type RoundBottomBanner } from "@/components/admin-round-bottom-banner";
import {AdminHomepageDrawer,type HomepageDrawerId} from "@/components/admin-homepage-drawer";
import {AdminDesktopHero,desktopHeroProblem} from "@/components/admin-desktop-hero";
import type {DesktopHero} from "@shared/desktop-hero";
import {campaignProductId,type CampaignProductOption} from "@/lib/campaign-product-picker";
import { AdminHomeSections, DEFAULT_HOME_SECTIONS, type HomeHeader, type HomeSection, type QuickActionId } from "@/components/admin-home-sections";

type HomeBanner = {
  id:string;title:string;subtitle:string;buttonText:string;imageId:string;
  imageWidth?:number;imageHeight?:number;
  mobileImageId?:string;mobileImageWidth?:number;mobileImageHeight?:number;
  linkType:'none'|'product'|'page'|'url'|'category'|'subcategory';productId:string|number|null;pagePath:string;externalUrl:string;
  category?:string;subcategoryId?:string;
};
type ProductOption=CampaignProductOption & {assigned_customer_id?:string|number|null;barcode?:string|null};
const isBannerProduct=(product:ProductOption)=>Boolean(campaignProductId(product.id))&&product.is_active!==false&&product.assigned_customer_id==null;
const pageDestinations=[
  {path:'/(tabs)',label:'Ana Sayfa'}, {path:'/(tabs)/products',label:'Ürünler'},
  {path:'/(tabs)/discover',label:'Keşfet'}, {path:'/(tabs)/menu',label:'Menü'},
  {path:'/ledger',label:'Defter'}, {path:'/notifications',label:'Bildirimler'}
];
type HomeCategoryCard = { category: string; label: string; imageId: string; tags?: string[]; subcategories?: HomeSubcategory[] };

type HomepageConfig = {
  categories: string[];
  detectedCategories: string[];
  banners: HomeBanner[];
  categoryCards: HomeCategoryCard[];
  availableTags?: string[];
  ledgerTileImageId?: string;
  sliderAutoPlay: boolean;
  sliderIntervalMs: number;
  roundBottomBanner?: RoundBottomBanner;
  refreshAnimationImageId?: string;
  homeHeader?: HomeHeader;
  homeSections?: HomeSection[];
};

async function loadHomepageConfig(): Promise<HomepageConfig> {
  const response = await fetch("/api/admin/homepage", { credentials: "include", cache:"no-store" });
  if (!response.ok) throw new Error("Ana sayfa ayarları alınamadı");
  return response.json();
}

async function loadDesktopHero(): Promise<DesktopHero> {
  const response = await fetch("/api/admin/desktop-hero", { credentials: "include", cache:"no-store" });
  if (!response.ok) throw new Error("Masaüstü üst alan ayarları alınamadı");
  return response.json();
}

const pageDetails:Record<HomepageDrawerId,{title:string;description:string}>={
 sections:{title:"Mobil Ana Sayfa Bölümleri",description:"Mobil uygulamanın vitrin bölümlerini, hızlı işlemlerini ve üst alanını düzenleyin."},
 categories:{title:"Kategoriler",description:"Kategori kartlarını, görsellerini, alt kategorileri ve sıralamayı düzenleyin."},
 campaign:{title:"Yuvarlak Alt Banner",description:"Yuvarlak kampanya görselini, ürünleri ve yayın ayarlarını düzenleyin."},
 banners:{title:"Ana Sayfa Mobil ve Masaüstü",description:"Mobil ve masaüstü banner görsellerini, bağlantılarını ve kaydırma ayarlarını düzenleyin."}
};
export default function AdminHomepage({section}:{section:HomepageDrawerId}) {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<HomepageConfig>({
    queryKey: ["/api/admin/homepage"],
    queryFn: loadHomepageConfig,
    refetchOnWindowFocus:false,
    refetchOnReconnect:false,
  });

  const [categories, setCategories] = useState<string[]>([]);
  const [newCategory, setNewCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [banners, setBanners] = useState<HomeBanner[]>([]);
  const [productSearch,setProductSearch]=useState<Record<string,string>>({});
  const {
    data:productOptions=[],
    isLoading:productsLoading,
    isError:productsError,
    error:productsErrorDetail,
    refetch:refetchProducts,
  }=useQuery<ProductOption[]>({
    queryKey:["/api/admin/b2b-products"],
    staleTime:60_000,
    retry:1,
  });
  const [categoryCards, setCategoryCards] = useState<HomeCategoryCard[]>([]);
  const [ledgerTileImageId, setLedgerTileImageId] = useState('');
  const [sliderAutoPlay, setSliderAutoPlay] = useState(true);
  const [sliderIntervalMs, setSliderIntervalMs] = useState(5000);
  const [roundBottomBanner,setRoundBottomBanner]=useState<RoundBottomBanner>(DEFAULT_ROUND_BOTTOM_BANNER);
  const [refreshAnimationImageId,setRefreshAnimationImageId]=useState('');
  const [homeHeader,setHomeHeader]=useState<HomeHeader>({enabled:true,tagline:"Toptan alışverişin akıllı yolu"});
  const [homeSections,setHomeSections]=useState<HomeSection[]>(DEFAULT_HOME_SECTIONS);
  const [drawerOpen,setDrawerOpen]=useState(true);
  const [categorySearch,setCategorySearch]=useState("");
  const {data:savedHero,isError:heroError}=useQuery<DesktopHero>({
    queryKey:["/api/admin/desktop-hero"],queryFn:loadDesktopHero,enabled:section==="banners",
    refetchOnWindowFocus:false,refetchOnReconnect:false,
  });
  const [desktopHero,setDesktopHero]=useState<DesktopHero|null>(null);
  const [heroOpen,setHeroOpen]=useState(true);
  useEffect(()=>{if(savedHero)setDesktopHero(savedHero);},[savedHero]);
  const details=pageDetails[section];

  useEffect(() => {
    if (!data) return;
    setCategories(data.categories || []);
    setBanners(data.banners || []);
    setCategoryCards(data.categoryCards || []);
    setLedgerTileImageId(data.ledgerTileImageId || '');
    setSliderAutoPlay(data.sliderAutoPlay !== false);
    setSliderIntervalMs(data.sliderIntervalMs || 5000);
    setRoundBottomBanner(data.roundBottomBanner||DEFAULT_ROUND_BOTTOM_BANNER);
    setRefreshAnimationImageId(data.refreshAnimationImageId||'');
    setHomeHeader(data.homeHeader || {enabled:true,tagline:"Toptan alışverişin akıllı yolu"});
    setHomeSections(data.homeSections || DEFAULT_HOME_SECTIONS);
  }, [data]);

  const suggestions = useMemo(() => {
    const selected = new Set(categories.map((item) => item.toLocaleLowerCase("tr-TR")));
    return (data?.detectedCategories || []).filter(
      (item) => !selected.has(item.toLocaleLowerCase("tr-TR")),
    );
  }, [categories, data?.detectedCategories]);

  async function uploadMedia(file: File, onReady: (id: string, imageWidth?: number, imageHeight?: number) => void | Promise<void>, purpose?: "mobile_banner" | typeof SLIDER_BANNER_PURPOSE | typeof MOBILE_SLIDER_BANNER_PURPOSE, publishImmediately=false) {
    if (file.size > 3 * 1024 * 1024) {
      toast({ title: "Görsel büyük", description: "En fazla 3 MB PNG, JPEG, WebP veya GIF yüklenebilir.", variant: "destructive" });
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Görsel okunamadı"));
        reader.readAsDataURL(file);
      });
      if (purpose === SLIDER_BANNER_PURPOSE || purpose === MOBILE_SLIDER_BANNER_PURPOSE) {
        const size = await new Promise<{width:number;height:number}>((resolve,reject)=>{
          const image = new Image();
          image.onload=()=>resolve({width:image.naturalWidth,height:image.naturalHeight});
          image.onerror=()=>reject(new Error("Görsel ölçüleri okunamadı."));
          image.src=dataUrl;
        });
        if(!(purpose===MOBILE_SLIDER_BANNER_PURPOSE?isExactMobileSliderBannerSize(size):isExactSliderBannerSize(size))) throw new Error(purpose===MOBILE_SLIDER_BANNER_PURPOSE?mobileSliderBannerSizeError(size):sliderBannerSizeError(size));
      }
      const response = await fetch("/api/admin/homepage/media", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl, ...(purpose ? { purpose } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Görsel kaydedilemedi");
      if(!/^[a-f0-9]{32}$/.test(String(result.id)))throw new Error('Görsel kimliği geçersiz');
      await onReady(String(result.id), Number(result.imageWidth)||undefined, Number(result.imageHeight)||undefined);
      if(!publishImmediately)toast({ title: "Görsel yüklendi", description: "Yayımlamak için değişiklikleri kaydedin." });
    } catch (error) {
      toast({ title: "Görsel yüklenemedi", description: error instanceof Error ? error.message : "Tekrar deneyin", variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }

  async function publishActionIcon(slot:QuickActionId,imageId:string|null){
    const response=await fetch(`/api/admin/homepage/action-icons/${slot}`,{
      method:"PUT",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({imageId}),
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||"Simge yayımlanamadı");
    const actionImageIds=result.actionImageIds as HomeSection['actionImageIds'];
    if(!actionImageIds||(actionImageIds[slot]||null)!==imageId)throw new Error("Sunucu simge kaydını doğrulamadı");
    setHomeSections(current=>current.map(section=>section.id==="actions"?{...section,actionImageIds}:section));
    // Verify that the same public feed read by the mobile app exposes the saved ID.
    let published=false;
    try{
      const publicResponse=await fetch(`/api/public/homepage?t=${Date.now()}`,{cache:"no-store"});
      if(publicResponse.ok){
        const config=await publicResponse.json() as HomepageConfig;
        const actual=config.homeSections?.find(section=>section.id==="actions")?.actionImageIds?.[slot]||null;
        published=actual===imageId;
      }
    }catch{/* Saved, but public readback is unavailable. */}
    toast(published?{title:"Simge yayımlandı",description:"Mobil ana sayfa kaydı doğrulandı."}
      :{title:"Simge kaydedildi",description:"Mobil yayın henüz doğrulanamadı.",variant:"destructive"});
  }
  async function removeActionIcon(slot:QuickActionId){
    setUploading(true);
    try{await publishActionIcon(slot,null);}
    catch(error){toast({title:"Simge kaldırılamadı",description:error instanceof Error?error.message:"Tekrar deneyin",variant:"destructive"});}
    finally{setUploading(false);}
  }

  function addBanner() {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16))).map((x) => x.toString(16).padStart(2, "0")).join("");
    setBanners((items) => [...items, {
      id,title:"",subtitle:"",buttonText:"Ürünleri Keşfet",imageId:"",
      linkType:"none" as const,productId:null,pagePath:"",externalUrl:"",
    }].slice(0,12));
  }

  function addCategory(raw: string) {
    const clean = raw.trim().replace(/\s+/g, " ");
    if (!clean) return;

    if (categories.some((item) => item.toLocaleLowerCase("tr-TR") === clean.toLocaleLowerCase("tr-TR"))) {
      setNewCategory("");
      return;
    }

    setCategories((current) => [...current, clean].slice(0, 30));
    setNewCategory("");
  }

  function move(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= categories.length) return;

    setCategories((current) => {
      const copy = [...current];
      [copy[index], copy[nextIndex]] = [copy[nextIndex], copy[index]];
      return copy;
    });
  }

  async function save() {
    if(uploading||saving||!data)return;
    if(section==="categories")for (const category of categories) {
      const subcategories = categoryCards.find(card => card.category === category)?.subcategories || [];
      const seen = new Set<string>();
      for (const item of subcategories) {
        const name = item.name.trim().replace(/\s+/g, " ");
        const key = name.toLocaleLowerCase("tr-TR");
        if (!name || seen.has(key) || !(item.tags?.length || item.titleKeywords?.length)) {
          toast({
            title: "Alt kategori bilgilerini kontrol edin",
            description: category + ": Her alt kategorinin benzersiz adı ve en az bir ürün etiketi veya başlık ifadesi olmalıdır.",
            variant: "destructive",
          });
          return;
        }
        seen.add(key);
      }
    }
    const invalid=section==="banners"&&banners.find(banner=>
      (banner.linkType==='product'&&(!banner.productId||!productOptions.some(p=>isBannerProduct(p)&&campaignProductId(p.id)===campaignProductId(banner.productId))))||
      (banner.linkType==='page'&&!pageDestinations.some(page=>page.path===banner.pagePath))||
      ((banner.linkType==='category'||banner.linkType==='subcategory')&&!categories.includes(banner.category||''))||
      (banner.linkType==='subcategory'&&!categoryCards.find(card=>card.category===banner.category)?.subcategories?.some(sub=>sub.id===banner.subcategoryId))||
      (banner.linkType==='url'&&!/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(banner.externalUrl||''))
    );
    if(invalid){
      toast({title:"Banner bağlantısı eksik veya geçersiz",
        description:"Ürün, kategori, alt kategori, uygulama sayfası veya HTTPS adresini kontrol edin.",variant:"destructive"});
      return;
    }
    const heroProblem=section==="banners"&&desktopHero?desktopHeroProblem(desktopHero):null;
    if(heroProblem){
      toast({title:"Üst alan bağlantısı eksik",description:heroProblem,variant:"destructive"});
      return;
    }
    if(section==="campaign"&&roundBottomBanner.enabled){
      if(!roundBottomBanner.imageId||!roundBottomBanner.productIds.length){
        toast({title:"Yuvarlak Alt Banner tamamlanmadı",description:"Yayın için yuvarlak görsel ve en az bir ürün atayın.",variant:"destructive"});
        return;
      }
      if(roundBottomBanner.endAt&&new Date(roundBottomBanner.endAt).getTime()<=Date.now()){
        toast({title:"Kampanya bitiş tarihi geçmiş",description:"Gelecekte bir tarih seçin veya bitiş tarihini temizleyin.",variant:"destructive"});
        return;
      }
    }
    setSaving(true);
    try {
      // Only save the settings edited on the current page.
      const payload=section==="categories"?{categories,categoryCards:categoryCards.filter(x=>categories.includes(x.category)),ledgerTileImageId}:section==="banners"?{banners,sliderAutoPlay,sliderIntervalMs}:section==="campaign"?{roundBottomBanner}:{refreshAnimationImageId,homeHeader,homeSections};
      const response = await apiRequest("PUT", "/api/admin/homepage", payload);
      const result = await response.json() as HomepageConfig;
      if(section==="banners"&&desktopHero){
        const heroResponse=await apiRequest("PUT","/api/admin/desktop-hero",desktopHero);
        queryClient.setQueryData(["/api/admin/desktop-hero"],await heroResponse.json());
      }
      setCategories(result.categories || []);
      setBanners(result.banners || []);
      setLedgerTileImageId(result.ledgerTileImageId || '');
      setRoundBottomBanner(result.roundBottomBanner||DEFAULT_ROUND_BOTTOM_BANNER);
      setRefreshAnimationImageId(result.refreshAnimationImageId||'');
      setHomeHeader(result.homeHeader || homeHeader);
      setHomeSections(result.homeSections || DEFAULT_HOME_SECTIONS);
      setCategoryCards(result.categoryCards || []);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/admin/homepage"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/public/homepage"] }),
      ]);
      toast({
        title: "Ana sayfa güncellendi",
        description: details.title+" ayarları kaydedildi.",
      });
    } catch (error) {
      toast({
        title: "Kaydedilemedi",
        description: error instanceof Error ? error.message : "Ana sayfa ayarları kaydedilemedi",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="absolute inset-0 flex min-h-0 min-w-0 flex-col overflow-clip bg-muted/20">
      <div className="z-10 shrink-0 border-b bg-background">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border bg-background">
              <PanelsTopLeft className="h-5 w-5" />
            </span>
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Uygulama İçi Düzen</p>
              <h1 className="text-xl font-black tracking-tight sm:text-2xl">{details.title}</h1>
              <p className="text-sm text-muted-foreground">
                {details.description}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
          <Button onClick={save} disabled={saving || uploading || isLoading || !data}>
            <Save className="mr-2 h-4 w-4" />
            {saving ? "Kaydediliyor…" : "Değişiklikleri Kaydet"}
          </Button>
          </div>
        </div>

      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain [scrollbar-gutter:stable]" data-testid="admin-homepage-scroll">
        <div className="mx-auto w-full max-w-6xl px-5 pb-10 pt-1 sm:px-8">
        {!data&&<p role="status" className="mt-5 rounded-xl border bg-background p-4 text-sm">{isLoading?"Ayarlar yükleniyor…":"Ayarlar alınamadı. Sayfayı yenileyin."}</p>}
        {data&&<>
        {section==="sections"&&<AdminHomepageDrawer id="sections" title="Mobil Ana Sayfa Bölümleri"
          description="Flash ürünler, özel fırsatlar, çok satanlar, markalar, video, tekrar sipariş, hızlı işlemler ve logolu üst alanı yönet."
          summary={homeSections.filter(item=>item.enabled).length+" bölüm açık"}
          open={drawerOpen} onToggle={()=>setDrawerOpen(open=>!open)}>
          <AdminHomeSections sections={homeSections} onChange={setHomeSections}
            refreshAnimationImageId={refreshAnimationImageId}
            uploadRefreshGif={file=>{void uploadMedia(file,id=>setRefreshAnimationImageId(id));}}
            removeRefreshGif={()=>setRefreshAnimationImageId('')}
            header={homeHeader} onHeaderChange={setHomeHeader} products={productOptions}
            productsLoading={productsLoading} productsError={productsError} onRetryProducts={()=>void refetchProducts()}
            uploadBrandLogo={(file,ready)=>{void uploadMedia(file,ready);}}
            uploadActionIcon={(slot,file)=>{void uploadMedia(file,id=>publishActionIcon(slot,id),undefined,true);}}
            uploadFlashBanner={file=>{void uploadMedia(file,id=>setHomeSections(current=>current.map(section=>section.id==="flash"?{...section,flashBannerImageId:id}:section)),"mobile_banner");}}
            uploadReorderBanner={file=>{void uploadMedia(file,id=>setHomeSections(current=>current.map(section=>section.id==="reorder"?{...section,reorderBannerImageId:id}:section)),"mobile_banner");}}
            removeActionIcon={slot=>{void removeActionIcon(slot);}} uploading={uploading||saving}/>
        </AdminHomepageDrawer>}

        {section==="categories"&&<AdminHomepageDrawer id="categories" title="Kategoriler"
          description="Kategori kartlarını, görsellerini, alt kategorileri ve sıralamayı yönetin."
          summary={categories.length+" kategori"} open={drawerOpen}
          onToggle={()=>setDrawerOpen(open=>!open)}>

          <div className="p-5">
            <div className="flex max-w-xl gap-2">
              <Input
                value={newCategory}
                onChange={(event) => setNewCategory(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addCategory(newCategory);
                  }
                }}
                placeholder="Yeni kategori adı"
                maxLength={80}
              />
              <Button type="button" variant="outline" onClick={() => addCategory(newCategory)}>
                <Plus className="mr-2 h-4 w-4" />
                Ekle
              </Button>
            </div>

            <div className="mt-5 rounded-xl border bg-muted/20 p-4 space-y-3">
              <h3 className="font-bold">Defterim geçiş butonu</h3>
              <p className="text-xs text-muted-foreground">Mobil ana sayfa kategorilerindeki ilk kutu artık Defterim olur. Önerilen görsel: 512×512 PNG, WebP veya GIF. Maksimum 3 MB.</p>
              {ledgerTileImageId ? <img className="h-20 w-20 rounded-lg object-contain" alt="Defterim buton görseli" src={`/api/public/homepage/media/${ledgerTileImageId}`}/> : null}
              <div className="flex items-center gap-3">
                <label className="cursor-pointer rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-muted">
                  {uploading ? "Yükleniyor…" : "Görsel / GIF Yükle"}
                  <input type="file" className="hidden" disabled={uploading} accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={event => {const file=event.target.files?.[0]; if(file) void uploadMedia(file,setLedgerTileImageId);event.target.value="";}}/>
                </label>
                {ledgerTileImageId ? <Button variant="ghost" size="sm" onClick={()=>setLedgerTileImageId('')}>Görseli kaldır</Button>:null}
              </div>
            </div>
            <div className="mt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Kategori Listesi <span className="text-xs font-normal text-muted-foreground">· {categories.length} kategori</span></h3><Input value={categorySearch} onChange={event=>setCategorySearch(event.target.value)} placeholder="Kategori ara..." className="w-full sm:w-64"/></div>
              <div className="overflow-x-auto rounded-xl border bg-background">
                <table className="w-full min-w-[660px] text-left text-sm">
                  <thead className="border-b bg-muted/40 text-xs text-muted-foreground"><tr>{["Sıra","Görsel","Kategori","Alt kategori","Etiket","İşlem"].map(h=><th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
                  <tbody>{categories.map((category,index)=>({category,index})).filter(({category})=>category.toLocaleLowerCase("tr-TR").includes(categorySearch.trim().toLocaleLowerCase("tr-TR"))).map(({category,index})=>{
                    const card=categoryCards.find(item=>item.category===category),saved=Boolean(data?.categories?.includes(category));
                    const href="/ana-sayfa/kategori/"+encodeURIComponent(category);
                    return <tr key={category} className="border-b last:border-b-0 hover:bg-muted/20">
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{index+1}</td>
                      <td className="px-3 py-2">{card?.imageId?<img alt="" className="h-10 w-10 rounded-md border object-contain" src={"/api/public/homepage/media/"+card.imageId}/>:<span className="flex h-10 w-10 items-center justify-center rounded-md bg-muted"><PanelsTopLeft className="h-4 w-4"/></span>}</td>
                      <td className="px-3 py-2 font-semibold">{saved?<Link href={href} className="hover:underline">{card?.label||category}</Link>:<span>{category}</span>}{card?.label&&card.label!==category&&<span className="block text-xs font-normal text-muted-foreground">{category}</span>}</td>
                      <td className="px-3 py-2 tabular-nums">{card?.subcategories?.length||0}</td>
                      <td className="px-3 py-2 tabular-nums">{card?.tags?.length||0}</td>
                      <td className="px-3 py-2"><div className="flex items-center justify-end gap-1">
                        <Button type="button" size="icon" variant="ghost" disabled={index===0||saving} onClick={()=>move(index,-1)} aria-label="Yukarı taşı"><ArrowUp className="h-4 w-4"/></Button>
                        <Button type="button" size="icon" variant="ghost" disabled={index===categories.length-1||saving} onClick={()=>move(index,1)} aria-label="Aşağı taşı"><ArrowDown className="h-4 w-4"/></Button>
                        <Button type="button" size="icon" variant="ghost" disabled={saving} onClick={()=>{if(window.confirm(category+" kategorisi listeden çıkarılsın mı?"))setCategories(current=>current.filter(item=>item!==category));}} aria-label="Kategoriyi sil"><Trash2 className="h-4 w-4"/></Button>
                        {saved?<Link href={href} className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-bold hover:bg-muted">Detaylar <ChevronRight className="h-4 w-4"/></Link>:<span className="whitespace-nowrap text-xs text-muted-foreground">Önce kaydedin</span>}
                      </div></td>
                    </tr>;
                  })}</tbody>
                </table>
                {!categories.some(category=>category.toLocaleLowerCase("tr-TR").includes(categorySearch.trim().toLocaleLowerCase("tr-TR")))&&<p className="p-6 text-center text-sm text-muted-foreground">Kategori bulunamadı.</p>}
              </div>
            </div>

            {suggestions.length > 0 ? (
              <div className="mt-6 border-t pt-5">
                <div className="text-sm font-semibold">Ürünlerden algılanan kategoriler</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Ürünlerde kullanılan kategorileri tek tıkla ana sayfaya ekleyebilirsiniz.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {suggestions.map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => addCategory(category)}
                      className="inline-flex h-9 items-center rounded-lg border bg-background px-3 text-sm font-medium transition-colors hover:bg-muted"
                    >
                      <Plus className="mr-1.5 h-3.5 w-3.5" />
                      {category}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="mt-7 rounded-xl border bg-[#f6f7f9] p-4">
              <div className="mb-3 text-sm font-bold">Ana sayfa önizlemesi</div>
              <div className="mb-3 text-lg font-black">Kategoriler</div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {categories.length ? categories.map((category, index) => (
                  <div
                    key={`preview-${category}-${index}`}
                    className="flex h-10 min-w-[145px] shrink-0 items-center justify-center rounded-lg border bg-white px-4 text-sm font-semibold"
                  >
                    {category || "Kategori"}
                  </div>
                )) : (
                  <div className="text-sm text-muted-foreground">Kategori eklediğinizde burada görünür.</div>
                )}
              </div>
            </div>
          </div>
        </AdminHomepageDrawer>}

        {section==="campaign"&&<AdminHomepageDrawer id="campaign" title="Yuvarlak Alt Banner"
          description="Flash ürünler ve kampanyalar için sağ alt görseli, sayfa tasarımı ve ürün atamalarını düzenleyin."
          summary={roundBottomBanner.productIds.length+" ürün"}
          open={drawerOpen} onToggle={()=>setDrawerOpen(open=>!open)}>
          <AdminRoundBottomBanner
          value={roundBottomBanner}
          onChange={setRoundBottomBanner}
          products={productOptions}
          productLoading={productsLoading}
          productLoadError={productsError
            ? (productsErrorDetail instanceof Error?productsErrorDetail.message:"Katalog alınamadı")
            : undefined}
          onRetryProducts={()=>{void refetchProducts();}}
          uploading={uploading}
          upload={(file,ready)=>uploadMedia(file,ready)}
          inDrawer
        />
        </AdminHomepageDrawer>}

        {section==="banners"&&<AdminHomepageDrawer id="desktop-hero" title="Masaüstü Üst Alan"
          description="Sitenin en üstünde, arama barının altındaki tam genişlik banner alanı. Yalnızca masaüstünde görünür."
          summary={desktopHero?(!desktopHero.enabled?"Kapalı":desktopHero.banners.length?desktopHero.banners.length+" banner":"Hazır banner"):undefined}
          open={heroOpen} onToggle={()=>setHeroOpen(open=>!open)}>
          {desktopHero?<AdminDesktopHero value={desktopHero} busy={uploading||saving} onBusyChange={setUploading}
            onChange={update=>setDesktopHero(current=>current&&update(current))}
            products={productOptions.filter(isBannerProduct)}
            categories={categories.map(category=>({value:category,label:categoryCards.find(card=>card.category===category)?.label||category}))}/>
            :<p role="status" className="p-5 text-sm text-muted-foreground">{heroError?"Üst alan ayarları alınamadı. Sayfayı yenileyin.":"Üst alan ayarları yükleniyor…"}</p>}
        </AdminHomepageDrawer>}

        {section==="banners"&&<AdminHomepageDrawer id="banners" title="Ana Sayfa Bannerları · Mobil ve Masaüstü"
          description="Mobil ve masaüstü görsellerini ayrı yükleyin; bağlantı ve kaydırma ayarları ortaktır."
          summary={banners.length+" banner"} open={drawerOpen}
          onToggle={()=>setDrawerOpen(open=>!open)}
          actions={<Button type="button" size="sm" variant="outline"
            onClick={()=>{addBanner();setDrawerOpen(true);}}
            disabled={banners.length>=12}>
            <Plus className="mr-2 h-4 w-4"/>Banner Ekle
          </Button>}>
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-muted/20 p-4">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={sliderAutoPlay} onChange={(e) => setSliderAutoPlay(e.target.checked)} />
                Otomatik kaydır
              </label>
              <label className="flex items-center gap-2 text-sm font-semibold">
                Süre (saniye)
                <Input type="number" min={2.5} max={15} step={0.5} value={sliderIntervalMs / 1000} className="w-24"
                  onChange={(e) => setSliderIntervalMs(Math.max(2500, Math.min(15000, Math.round(Number(e.target.value || 5) * 1000))))} />
              </label>
              <span className="text-xs text-muted-foreground">2,5–15 saniye arasında ayarlanabilir.</span>
            </div>

            {banners.length ? banners.map((banner, index) => (
              <div key={banner.id} className="rounded-xl border p-4">
                <div className="mb-3 flex items-center justify-between">
                  <strong className="text-sm">Banner {index + 1}</strong>
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" aria-label="Yukarı taşı" disabled={!index} onClick={() => setBanners(items => { const next = [...items]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}><ArrowUp className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" aria-label="Aşağı taşı" disabled={index >= banners.length - 1} onClick={() => setBanners(items => { const next = [...items]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; return next; })}><ArrowDown className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" aria-label="Bannerı sil" onClick={() => setBanners(items => items.filter(x => x.id !== banner.id))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="space-y-1 text-xs font-semibold">Başlık<Input maxLength={120} value={banner.title} onChange={e => setBanners(items => items.map(x => x.id === banner.id ? { ...x, title: e.target.value } : x))} /></label>
                  <label className="space-y-1 text-xs font-semibold">Buton metni<Input maxLength={45} value={banner.buttonText} onChange={e => setBanners(items => items.map(x => x.id === banner.id ? { ...x, buttonText: e.target.value } : x))} /></label>
                  <label className="space-y-1 text-xs font-semibold md:col-span-2">Açıklama<Input maxLength={240} value={banner.subtitle} onChange={e => setBanners(items => items.map(x => x.id === banner.id ? { ...x, subtitle: e.target.value } : x))} /></label>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2 rounded-xl border bg-muted/20 p-3">
                  <label className="space-y-1 text-xs font-semibold">
                    Banner bağlantı tipi
                    <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={banner.linkType||'none'}
                      onChange={event=>setBanners(items=>items.map(x=>x.id===banner.id?
                        {...x,linkType:event.target.value as HomeBanner['linkType'],
                          productId:null,pagePath:'',externalUrl:'',category:'',subcategoryId:''}:x))}>
                      <option value="none">Bağlantı yok</option>
                      <option value="product">Ürün sayfasına git</option>
                      <option value="category">Kategori sayfasına git</option>
                      <option value="subcategory">Alt kategori sayfasına git</option>
                      <option value="page">Uygulama sayfasına git</option>
                      <option value="url">Harici HTTPS bağlantısı</option>
                    </select>
                  </label>
                  {banner.linkType==='product'&&<div className="space-y-2">
                    <label className="text-xs font-semibold">Ürün adı veya stok kodu ara
                      <Input placeholder="Ürün adı, stok kodu veya barkod ara..." value={productSearch[banner.id]||''}
                        onChange={event=>setProductSearch(q=>({...q,[banner.id]:event.target.value}))}/>
                    </label>
                    <select aria-label="Bannerın yönlendireceği ürün"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={campaignProductId(banner.productId)}
                      disabled={productsLoading||productsError}
                      onChange={event=>setBanners(items=>items.map(x=>x.id===banner.id?
                        {...x,productId:campaignProductId(event.target.value)||null}:x))}>
                      <option value="">Ürün seçin</option>
                      {productOptions.filter(isBannerProduct).filter(p=>{
                        const q=(productSearch[banner.id]||'').trim().toLocaleLowerCase('tr-TR');
                        return campaignProductId(p.id)===campaignProductId(banner.productId)||!q||
                          q.split(/\s+/).every(term=>[p.name,p.sku,p.barcode,p.brand].map(v=>String(v||'')).join(' ').toLocaleLowerCase('tr-TR').includes(term));
                      }).sort((a,b)=>Number(campaignProductId(b.id)===campaignProductId(banner.productId))-Number(campaignProductId(a.id)===campaignProductId(banner.productId))).slice(0,120).map(p=>
                        <option key={campaignProductId(p.id)} value={campaignProductId(p.id)}>{p.name} {p.sku?'· '+p.sku:''}</option>)}
                    </select>
                    {productsLoading?<p className="text-xs text-muted-foreground">Ürünler yükleniyor…</p>:productsError?<div className="flex items-center gap-2 text-xs text-destructive">Ürün listesi alınamadı.<Button type="button" variant="outline" size="sm" onClick={()=>void refetchProducts()}>Tekrar dene</Button></div>:!productOptions.some(isBannerProduct)?<p className="text-xs text-muted-foreground">Atanabilir aktif ürün bulunamadı.</p>:null}
                    {banner.productId&&productOptions.some(p=>isBannerProduct(p)&&campaignProductId(p.id)===campaignProductId(banner.productId))?<p className="text-xs font-semibold text-emerald-600">Ürün seçildi. Yayınlamak için değişiklikleri kaydedin.</p>:null}
                  </div>}
                  {(banner.linkType==='category'||banner.linkType==='subcategory')&&<div className="space-y-2">
                    <label className="block space-y-1 text-xs font-semibold">
                      Ana kategori
                      <select aria-label="Banner ana kategorisi"
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={banner.category||''}
                        onChange={event=>setBanners(items=>items.map(x=>x.id===banner.id?
                          {...x,category:event.target.value,subcategoryId:''}:x))}>
                        <option value="">Kategori seçin</option>
                        {categories.map(category=><option key={category} value={category}>{categoryCards.find(card=>card.category===category)?.label||category}</option>)}
                      </select>
                    </label>
                    {banner.linkType==='subcategory'&&<label className="block space-y-1 text-xs font-semibold">
                      Alt kategori
                      <select aria-label="Banner alt kategorisi"
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={banner.subcategoryId||''}
                        disabled={!banner.category}
                        onChange={event=>setBanners(items=>items.map(x=>x.id===banner.id?
                          {...x,subcategoryId:event.target.value}:x))}>
                        <option value="">Alt kategori seçin</option>
                        {(categoryCards.find(card=>card.category===banner.category)?.subcategories||[]).map(sub=>
                          <option key={sub.id} value={sub.id}>{sub.name}</option>)}
                      </select>
                      {banner.category&&!categoryCards.find(card=>card.category===banner.category)?.subcategories?.length&&
                        <p className="text-xs text-muted-foreground">Bu kategoriye henüz alt kategori eklenmemiş.</p>}
                    </label>}
                    {categories.includes(banner.category||'')&&(banner.linkType==='category'||categoryCards.find(card=>card.category===banner.category)?.subcategories?.some(sub=>sub.id===banner.subcategoryId))&&
                      <p className="text-xs font-semibold text-emerald-600">Kategori bağlantısı seçildi. Yayınlamak için değişiklikleri kaydedin.</p>}
                  </div>}
                  {banner.linkType==='page'&&<label className="space-y-1 text-xs font-semibold">
                    Açılacak uygulama sayfası
                    <select aria-label="Banner sayfa bağlantısı"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={banner.pagePath||''}
                      onChange={event=>setBanners(items=>items.map(x=>x.id===banner.id?
                        {...x,pagePath:event.target.value}:x))}>
                      <option value="">Sayfa seçin</option>
                      {pageDestinations.map(p=><option key={p.path} value={p.path}>{p.label}</option>)}
                    </select>
                  </label>}
                  {banner.linkType==='url'&&<label className="space-y-1 text-xs font-semibold">
                    Harici bağlantı (HTTPS)
                    <Input type="url" placeholder="https://example.com/..."
                      value={banner.externalUrl||''}
                      onChange={event=>setBanners(items=>items.map(x=>x.id===banner.id?
                        {...x,externalUrl:event.target.value}:x))}/>
                  </label>}
                  <p className="md:col-span-2 text-xs text-muted-foreground">
                    Görsele veya banner butonuna dokunulduğunda seçilen hedef açılır.
                    Bağlantı yoksa banner yalnızca görsel olarak gösterilir.
                  </p>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {([false,true] as const).map(mobile=>{
                    const id=mobile?banner.mobileImageId:banner.imageId;
                    const preview=id||(mobile?banner.imageId:banner.mobileImageId);
                    const label=mobile?"Mobil":"Masaüstü";
                    return <section key={label} className="min-w-0 space-y-3 rounded-xl border bg-muted/20 p-3">
                      <div><h4 className="text-sm font-bold">{label} Banner Görseli</h4><p className="text-xs text-muted-foreground">{mobile?"1200 × 900 px (4:3)":"1600 × 400 px (4:1)"} · En fazla 3 MB · PNG, JPG, WebP, GIF</p></div>
                      <div className="flex flex-wrap gap-2">
                        <label className={"relative inline-flex min-h-10 items-center overflow-clip rounded-lg border bg-background px-3 py-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-amber-500 "+(uploading?"cursor-not-allowed opacity-50":"cursor-pointer hover:bg-muted")}>{id?"Görseli Değiştir":"Görsel Ekle"}
                          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed" disabled={uploading} aria-label={label+" banner görseli yükle"} onChange={e=>{
                            const file=e.target.files?.[0];e.target.value="";
                            if(file)void uploadMedia(file,(imageId,imageWidth,imageHeight)=>setBanners(items=>items.map(x=>x.id===banner.id?(mobile?{...x,mobileImageId:imageId,mobileImageWidth:imageWidth,mobileImageHeight:imageHeight}:{...x,imageId,imageWidth,imageHeight}):x)),mobile?MOBILE_SLIDER_BANNER_PURPOSE:SLIDER_BANNER_PURPOSE);
                          }}/></label>
                        {id&&<Button type="button" variant="outline" size="sm" disabled={uploading} onClick={()=>setBanners(items=>items.map(x=>x.id===banner.id?(mobile?{...x,mobileImageId:"",mobileImageWidth:undefined,mobileImageHeight:undefined}:{...x,imageId:"",imageWidth:undefined,imageHeight:undefined}):x))}>Kaldır</Button>}
                      </div>
                      <div className={"relative overflow-hidden rounded-md border bg-[#171719] "+(mobile?"mx-auto w-full max-w-[270px] aspect-[4/3]":"w-full aspect-[4/1]")}>
                        {preview?<img src={"/api/public/homepage/media/"+preview} alt={label+" banner önizlemesi"} className={mobile&&(banner.title?.trim()||banner.subtitle?.trim()||banner.buttonText?.trim())?"absolute inset-y-0 right-0 h-full w-[53%] object-contain":"absolute inset-0 h-full w-full object-contain"}/>:<div className="absolute inset-0 flex items-center justify-center text-xs text-white/70">Görsel eklenmedi</div>}
                        {mobile&&preview&&(banner.title?.trim()||banner.subtitle?.trim()||banner.buttonText?.trim())?<div className="absolute inset-y-0 left-0 flex w-[48%] flex-col items-start justify-center gap-1 bg-[#171719] px-2.5 text-white"><strong className="line-clamp-2 text-xs">{banner.title}</strong><span className="line-clamp-2 text-[10px]">{banner.subtitle}</span>{banner.buttonText&&<span className="max-w-full truncate rounded bg-[#FFCD00] px-1.5 py-0.5 text-[10px] text-black">{banner.buttonText} ›</span>}</div>:null}
                      </div>
                      {!id&&preview&&<p className="text-xs text-amber-700">Ayrı görsel yüklenene kadar diğer cihaz görseli kullanılır.</p>}
                    </section>;
                  })}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Farklı piksel ölçüleri kabul edilmez. Görselleri yayımlamak için değişiklikleri kaydedin. Hazır tasarım üzerinde yazı varsa metin alanlarını boş bırakın.</p>
              </div>
            )) : <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">Banner bulunmuyor. Yeni bir banner ekleyerek başlayın.</p>}
          </div>
        </AdminHomepageDrawer>}
        </>}
        </div>
      </div>
    </div>
  );
}
