import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {addWorkspaceTab,closeWorkspaceTab,navigateWorkspaceTab,selectWorkspaceTab,MAX_WORKSPACE_TABS,type WorkspaceTabState} from "@shared/workspace-tab-state";
import { LayoutDashboard, Plus, X } from "lucide-react";
import { useLocation, useSearch } from "wouter";

const adminPages: Record<string,string> = {
  "/":"Dashboard", "/ana-sayfa":"Uygulama İçi Düzen",
  "/ana-sayfa/mobil-bolumler":"Mobil Ana Sayfa Bölümleri", "/ana-sayfa/kategoriler":"Kategoriler",
  "/ana-sayfa/yuvarlak-banner":"Yuvarlak Alt Banner", "/ana-sayfa/bannerlar":"Ana Sayfa Mobil ve Masaüstü", "/pazaryeri":"Pazaryeri",
  "/kayitlar":"Kayıtlar", "/istatistikler":"İstatistikler", "/musteriler":"Müşteriler",
  "/depolar":"Depolar", "/tedarikciler":"Tedarikçiler", "/faturalar":"Faturalar",
  "/urunler":"Ürünler", "/urunler/ekle":"Yeni Ürün", "/urun-ekle":"Yeni Ürün",
  "/urunler/ai-aktar":"AI Ürün Aktarımı", "/iade-islemleri":"İade İşlemleri",
  "/stok-durumu":"Stok Durumu", "/siparisler":"Siparişler", "/basvurular":"Başvurular",
  "/b2b-musteriler":"B2B Müşteriler", "/whatsapp-kampanyalar":"WhatsApp Merkezi",
  "/odeme-ekrani":"Ödeme Ekranı", "/reelsler":"Reelsler", "/bildirimler":"Bildirimler", "/stok-bildirim-talepleri":"Stok Bildirim Talepleri",
  "/ayarlar":"Ayarlar", "/yapay-zeka":"Yapay Zeka", "/urun-raporlari":"Ürün Raporları", "/meta":"Meta",
  "/kampanyalar/sureli":"Süreli Kampanyalar", "/destek":"Destek", "/yoneticiler":"Yöneticiler"
};
const shopPages: Record<string,string> = {
  overview:"Genel Bakış", sales:"Satış Faturaları", "sales-drafts":"Taslak Faturalar", purchases:"Satın Alma Faturaları", "purchase-drafts":"Alış Taslakları",
  products:"Ürünler", stock:"Stok Hareketleri", orders:"Siparişler", instruments:"Çek ve Senetler",
  banks:"Bankalar", parties:"Cari Hesaplar", suppliers:"Tedarikçi Firmalar",
  logistics:"Lojistik",freight:"Ambar",cargo:"Kargo",reports:"Raporlar", settings:"Ayarlar"
};

export function workspaceTabTitle(href: string, restricted: boolean): string | null {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const [path, search = ""] = href.split("?");
  const params = new URLSearchParams(search);
  if (path === "/dukkan") {
    if (params.get("create") === "sale") return "Dükkan · Yeni Satış";
    if (params.get("create") === "purchase") return "Dükkan · Yeni Alış";
    const tab = params.get("tab") || "overview";
    if (!Object.prototype.hasOwnProperty.call(shopPages, tab)) return null;
    if (tab === "products" && params.get("view") === "categories") return "Dükkan · Kategoriler";
    if (tab === "products" && params.has("category")) return "Dükkan · " + (params.get("categoryName") || params.get("category"));
    if (tab === "sales-drafts" && params.get("draftKind") === "purchase") return "Dükkan · Alış Taslakları";
    return "Dükkan · " + shopPages[tab];
  }
  if (path === "/dukkan/urunler/yeni") return "Dükkan · Yeni Ürün";
  const product = path.match(/^\/dukkan\/urunler\/(\d+)$/);
  if (product) return "Dükkan · Ürün #" + product[1];
  const party = path.match(/^\/dukkan\/cariler\/(new|\d+)$/);
  if (party) return party[1] === "new" ? "Dükkan · Yeni Cari" : "Dükkan · Cari #" + party[1];
  const invoice = path.match(/^\/dukkan\/faturalar\/((?:archive-)?\d+)$/);
  if (invoice) return "Dükkan · Fatura #" + invoice[1];
  if (restricted) return null;
  if (Object.prototype.hasOwnProperty.call(adminPages, path)) return adminPages[path];
  for (const [prefix, label] of [["/urunler/","Ürün"],["/siparisler/","Sipariş"],["/kayit/","Kayıt"],["/basvurular/","Başvuru"],["/b2b-musteriler/","Müşteri"],["/ana-sayfa/kategori/","Kategori"]]) {
    if (path.startsWith(prefix) && path.slice(prefix.length) && !path.slice(prefix.length).includes("/")) return label + " · " + path.slice(prefix.length);
  }
  return null;
}

// A tab represents a page, not the literal URL (query order, default tab,
// category display names and legacy purchase-draft links may differ).
export function workspaceTabIdentity(href: string): {page:string;store:string} {
  const [rawPath,search=""]=href.split("?");
  const path=rawPath==="/urun-ekle"?"/urunler/ekle":rawPath.replace(/\/$/,"")||"/";
  const params=new URLSearchParams(search);
  const store=path==="/dukkan"||path.startsWith("/dukkan/")?params.get("storeId")||"":"";
  if(path==="/dukkan"){
    let tab=params.get("tab")||"overview";
    if(tab==="sales-drafts"&&params.get("draftKind")==="purchase")tab="purchase-drafts";
    if(params.get("create")==="sale")return {page:JSON.stringify([path,"new-sale",params.get("b2bOrderId")||""]),store};
    if(params.get("create")==="purchase")return {page:JSON.stringify([path,"new-purchase"]),store};
    if(tab==="products"&&params.get("view")==="categories")return {page:JSON.stringify([path,tab,"categories"]),store};
    if(tab==="products"&&params.has("category"))return {page:JSON.stringify([path,tab,"category",params.get("category")]),store};
    return {page:JSON.stringify([path,tab]),store};
  }
  // Copying an invoice creates a different document; viewing/editing it is
  // one record tab. Different product/customer/invoice IDs stay separate.
  return {page:JSON.stringify([path,path.startsWith("/dukkan/faturalar/")&&params.get("mode")==="copy"?"copy":""]),store};
}
export function findWorkspaceTab(tabs:string[],href:string):number{
  const target=workspaceTabIdentity(href);
  const candidates=tabs.map((item,index)=>({index,...workspaceTabIdentity(item)})).filter(item=>item.page===target.page);
  const exact=candidates.find(item=>item.store===target.store);
  if(exact)return exact.index;
  // A URL without storeId is the default store route. Only reuse it if
  // there is no ambiguity with another explicit store for this page.
  if(candidates.length===1&&(!target.store||!candidates[0].store))return candidates[0].index;
  return -1;
}
export function upsertWorkspaceTab(tabs:string[],href:string):string[]{
  const index=findWorkspaceTab(tabs,href);
  if(index<0)return [...tabs.slice(-39),href];
  if(tabs[index]===href)return tabs;
  const previous=tabs[index];
  // Retain a known store in the stored link when a generic shortcut is used.
  const next=workspaceTabIdentity(previous).store&&!workspaceTabIdentity(href).store?previous:href;
  if(next===previous)return tabs;
  return tabs.map((item,i)=>i===index?next:item);
}
function readTabs(key:string,restricted:boolean,active:string,home:string):WorkspaceTabState{
 const fallback=workspaceTabTitle(active,restricted)?active:home;
 const valid=(item:unknown):item is string=>typeof item==="string"&&item.length<2048&&!!workspaceTabTitle(item,restricted);
 try{
  const saved:unknown=JSON.parse(sessionStorage.getItem(key)||"null");
  if(Array.isArray(saved)){
   const tabs=saved.filter(valid).reduce<string[]>((list,href)=>upsertWorkspaceTab(list,href),[]);
   const activeIndex=findWorkspaceTab(tabs,fallback);
   return navigateWorkspaceTab({tabs,activeIndex:activeIndex>=0?activeIndex:Math.max(0,tabs.length-1)},fallback);
  }
  if(saved&&typeof saved==="object"&&"tabs" in saved&&Array.isArray(saved.tabs)&&"activeIndex" in saved){
   const entries=saved.tabs.slice(0,MAX_WORKSPACE_TABS);
   const index=Number(saved.activeIndex);
   const activeIndex=Number.isInteger(index)?Math.max(0,entries.slice(0,Math.max(0,index)).filter(valid).length):0;
   const tabs=entries.filter(valid);
   return navigateWorkspaceTab({tabs,activeIndex:Math.min(activeIndex,Math.max(0,tabs.length-1))},fallback);
  }
 }catch{/* storage unavailable */}
 return {tabs:[fallback],activeIndex:0};
}

export function WorkspaceTabs({userId,restricted=false}:{userId:number;restricted?:boolean}){
 const [path,navigate]=useLocation();
 const search=useSearch();
 const active=path+(search?"?"+search:"");
 const storageKey="caliskan:workspace-tabs:v1:"+userId+":"+(restricted?"dukkan":"admin");
 const storeId=new URLSearchParams(search).get("storeId");
 const inShop=restricted||path==="/dukkan"||path.startsWith("/dukkan/");
 const home=inShop?"/dukkan?tab=overview"+(storeId?"&storeId="+encodeURIComponent(storeId):""):"/";
 const [model,setModel]=useState<WorkspaceTabState>(()=>readTabs(storageKey,restricted,active,home));
 const current=useRef(model);
 const dirty=useRef(false);
 const scroller=useRef<HTMLDivElement>(null);
 const commit=(next:WorkspaceTabState)=>{
  if(next===current.current)return;
  current.current=next;
  setModel(next);
 };
 useEffect(()=>{
  dirty.current=false;
  const mark=(event:Event)=>{
   if(event.target instanceof HTMLElement&&event.target.closest("form"))dirty.current=true;
  };
  document.addEventListener("input",mark,true);
  document.addEventListener("change",mark,true);
  return()=>{document.removeEventListener("input",mark,true);document.removeEventListener("change",mark,true);};
 },[active]);
 // Route changes from menus, links, save redirects or browser history replace
 // the active slot. They never append another tab.
 useLayoutEffect(()=>{
  if(workspaceTabTitle(active,restricted))commit(navigateWorkspaceTab(current.current,active));
 },[active,restricted]);
 useEffect(()=>{
  try{sessionStorage.setItem(storageKey,JSON.stringify(model));}catch{/* optional storage */}
 },[model,storageKey]);
 useEffect(()=>{
  // Only scroll the tab strip horizontally. scrollIntoView can move the outer
  // clipped admin viewport vertically and hide the header or current page.
  const rail=scroller.current,tab=rail?.querySelector<HTMLElement>('[aria-selected="true"]')?.parentElement;
  if(!rail||!tab)return;
  const outer=rail.getBoundingClientRect(),inner=tab.getBoundingClientRect();
  if(inner.left<outer.left)rail.scrollLeft+=inner.left-outer.left;
  else if(inner.right>outer.right)rail.scrollLeft+=inner.right-outer.right;
 },[model.activeIndex,model.tabs]);
 const visible=model.tabs,activeIndex=model.activeIndex;
 const canLeave=()=>!dirty.current||window.confirm("Kaydedilmemiş değişiklikler kaybolabilir. Sekme değiştirilsin mi?");
 const open=(index:number)=>{
  const previous=current.current;
  if(index===previous.activeIndex||!canLeave())return;
  const next=selectWorkspaceTab(previous,index);
  if(next===previous)return;
  commit(next);
  const href=next.tabs[next.activeIndex];
  if(href!==active)navigate(href);
 };
 const newTab=()=>{
  const previous=current.current;
  if(previous.tabs.length>=MAX_WORKSPACE_TABS||!canLeave())return;
  const next=addWorkspaceTab(previous,home);
  commit(next);
  if(home!==active)navigate(home);
 };
 const close=(index:number)=>{
  const previous=current.current,closingActive=index===previous.activeIndex;
  if(closingActive&&!canLeave())return;
  const next=closeWorkspaceTab(previous,index,home);
  if(next===previous)return;
  commit(next);
  const href=next.tabs[next.activeIndex];
  if(closingActive&&href!==active)navigate(href);
 };
  return <div className="relative z-10 shrink-0 border-b border-border bg-muted/60 px-2 pt-1.5 min-w-0" data-testid="workspace-tabs">
    <div className="flex min-w-0 items-center gap-1">
      <div ref={scroller} role="tablist" aria-label="Açık çalışma sekmeleri" className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto">
        {visible.map((href,index) => <div key={index} className={"group flex h-9 min-w-[112px] max-w-[220px] shrink-0 items-center rounded-t-xl border border-b-0 transition-colors " + (activeIndex===index ? "border-border bg-background text-foreground" : "border-transparent text-muted-foreground hover:bg-background/70")}>
          <button type="button" role="tab" aria-selected={activeIndex===index} title={workspaceTabTitle(href,restricted)||href}
            onClick={()=>open(index)} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            <LayoutDashboard className="h-3.5 w-3.5 shrink-0"/><span className="truncate">{workspaceTabTitle(href,restricted)}</span>
          </button>
          <button type="button" aria-label={(workspaceTabTitle(href,restricted)||"Sekme")+" kapat"} onClick={()=>close(index)}
            className="mr-1.5 rounded-full p-1 hover:bg-muted focus-visible:outline focus-visible:outline-ring"><X className="h-3.5 w-3.5"/></button>
        </div>)}
      </div>
      <button type="button" aria-label="Yeni sekme aç" title={visible.length>=MAX_WORKSPACE_TABS?"En fazla 40 sekme açılabilir":"Yeni sekme aç"} disabled={visible.length>=MAX_WORKSPACE_TABS} onClick={newTab}
        className="mb-1 shrink-0 rounded-full p-2 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"><Plus className="h-4 w-4"/></button>
    </div>
  </div>;
}
