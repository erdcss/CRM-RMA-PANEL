import {DukkanShippingExpenses} from "@/components/dukkan-shipping-expenses";
import {shippingCostFormPayload} from "@shared/dukkan-shipping-cost";
import {DukkanMoneyInput} from "@/components/dukkan-money-input";
import {exportDukkanInvoicePdf,renderDukkanInvoicePdf,showDukkanInvoicePrint} from "@/lib/dukkan-invoice-pdf";
import "@/styles/dukkan-invoice-lines.css";
import AdminOrders from "@/pages/admin-orders";
import {B2BOrderActionDialog,B2BOrderMenuItems,B2BOrderNote,mergeB2BSales,useB2BSalesOrders,type B2BOrderAction} from "@/components/dukkan-sales-b2b-orders";
import {EdmWorkspace} from "@/pages/admin-edm";
import {DukkanB2BInvoiceCreate} from "@/components/dukkan-b2b-order-accounting";
import {DukkanSalesDrafts} from "@/components/dukkan-sales-drafts";
import {invoiceStockWarnings} from "@/lib/dukkan-invoice-stock-warnings";
import {DukkanInvoiceStockWarning} from "@/components/dukkan-invoice-stock-warning";
import {groupedCategoryName} from "@shared/category-grouping";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, FormEvent, ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import {backOr,readNavigationSnapshot,registerNavigationSnapshot} from "@/lib/navigation-history";
import { useBranding } from "@/hooks/use-branding";
import {DukkanWorkspaceHeader,DukkanWorkspaceLayout} from "@/components/dukkan-workspace-shell";
import {DukkanSuperManagerPanel} from "@/components/dukkan-super-manager-panel";
import {DukkanInvoiceFormSettings} from "@/components/dukkan-invoice-form-settings";
import {DukkanDesktopDownload} from "@/components/dukkan-desktop-download";
import {DukkanTextSizeSettings} from "@/components/dukkan-text-size-settings";
import {DukkanAiDocumentImport,type AiDocumentDraft} from "@/components/dukkan-ai-document-import";
import {fileToProductDataUrl,normalizeProductImageUrl} from "@/lib/compress-image";
import {DukkanProductToolbar} from "@/components/dukkan-product-toolbar";
import {DukkanProductCategories,categoryKey} from "@/components/dukkan-product-categories";
import {DukkanProductThumbnailDrop} from "@/components/dukkan-product-thumbnail-drop";
import {DukkanStockWorkspace,type StockProduct} from "@/components/dukkan-stock-workspace";
import {DukkanDailyReports} from "@/components/dukkan-daily-reports";
import {DukkanTodayActivity} from "@/components/dukkan-today-activity";
import { DukkanCariSearchPicker } from "@/components/dukkan-cari-search-picker";
import {DukkanInvoicePicker} from "@/components/dukkan-invoice-picker";
import {DukkanInvoiceActionMenu} from "@/components/dukkan-invoice-action-menu";
import {DukkanInvoiceMailDialog,DukkanMailSettings} from "@/components/dukkan-mail";
import {Mail,Truck} from "lucide-react";
import {DukkanFreightDirectory} from "@/components/dukkan-logistics";
import {DukkanPttCargo} from "@/components/dukkan-ptt-cargo";
import {DukkanShippingType,DukkanShippingLabelDialog} from "@/components/dukkan-shipping";
import { DukkanCariActionsDrawer } from "@/components/dukkan-cari-actions-drawer";
import {DukkanNewProductProfitPanel} from "@/components/dukkan-new-product-profit-panel";
import {DukkanCampaignPriceControl} from "@/components/dukkan-campaign-price-control";
import type {ProductVatSettings} from "@/lib/dukkan-profit-price";
import {applyDukkanNewProductMarkup,updateDukkanNewProductPrice,type DukkanMarkupChoice} from "@/lib/dukkan-product-create-markup";
import {DEFAULT_PRODUCT_TOOLBAR,paginateDukkanProducts,restoreProductToolbar,selectDukkanProducts,type ProductToolbarState} from "@/lib/dukkan-product-toolbar";
import { CalendarDays, Zap, ShoppingCart, Building2, Plus, Copy, Pencil, RefreshCw, Store, Trash2, ShieldCheck, Eye, EyeOff, Download, Activity, Users, Package, FileText, BarChart3, ChevronRight, ArrowUpRight, LayoutDashboard, Wallet, Landmark, ReceiptText, Boxes, Clock3, Search, Menu, X, Lock, ImagePlus, Link2, CheckCircle2, UploadCloud, Loader2 } from "lucide-react";

type Entry = Record<string, any>;
type Field = { key: string; label: string; type?: "text" | "number" | "date" | "time" | "select"; options?: Array<{ value: string; label: string }>; required?: boolean };
type DocLine = { productId: string; quantity: string; unitPrice: string; taxRate: string };
type Section = "overview" | "sales" | "sales-drafts" | "purchases" | "purchase-drafts" | "products" | "stock" | "orders" | "instruments" | "banks" | "parties" | "suppliers" | "logistics" | "freight" | "cargo" | "reports" | "settings" | "official-sales" | "official-purchases" | "official-stock";
const SECTIONS: Array<{ key: Section; label: string }> = [
  { key:"overview",label:"Genel Bakış" },{key:"sales",label:"Satış Siparişleri"},{key:"official-sales",label:"Satış Faturaları"},{key:"sales-drafts",label:"Taslak Satış Siparişleri"},
  {key:"purchases",label:"Satın Alma Siparişleri"},{key:"official-purchases",label:"Satın Alma Faturaları"},{key:"purchase-drafts",label:"Taslak Satın Alma Siparişleri"},{key:"products",label:"Ürünler"},
  {key:"stock",label:"Stok Hareketleri"},{key:"official-stock",label:"Resmi Stok Hareketleri"},{key:"orders",label:"Siparişler"},
  {key:"instruments",label:"Çek ve Senetler"},{key:"banks",label:"Bankalar"},
  {key:"parties",label:"Cari Hesaplar"},{key:"suppliers",label:"Tedarikçi Firmalar"},{key:"logistics",label:"Lojistik"},{key:"freight",label:"Ambar"},{key:"cargo",label:"Kargo"},{key:"reports",label:"Raporlar"},{key:"settings",label:"Ayarlar"}
];
const purchaseInvoiceNow=()=>{
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const part=(type:string)=>parts.find(p=>p.type===type)?.value||"";
  return {date:part("year")+"-"+part("month")+"-"+part("day"),time:part("hour")+":"+part("minute")};
};
const NEW_LINE: DocLine = { productId:"",quantity:"1",unitPrice:"0",taxRate:"20" };
// Native number inputs use an ungrouped decimal string; preserve real fractional quantities.
const normalizeInvoiceQuantity=(value:unknown)=>{
  const raw=String(value??"").trim();
  if(!raw)return "";
  const n=Number(raw);
  return Number.isFinite(n)?String(n):raw;
};
const currency=(v: unknown)=>Number(v||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const fmt=(v:unknown)=>v===null||v===undefined?"—":String(v);
// PostgreSQL NUMERIC(16,3) values arrive as strings; format them as quantities, not raw decimals.
const formatProductQuantity=(v:unknown)=>{
  if(v===null||v===undefined||(typeof v==="string"&&!v.trim()))return "—";
  const n=Number(v);
  return Number.isFinite(n)?n.toLocaleString("tr-TR",{minimumFractionDigits:0,maximumFractionDigits:3}):"—";
};
const api=async(path:string,options?:RequestInit)=>{
  const response=await fetch(path,{credentials:"include",cache:"no-store",...options,headers:{"Content-Type":"application/json",...(options?.headers||{})}});
  const value=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(value.error||"İşlem tamamlanamadı");
  return value;
};
const buttonClass="inline-flex items-center justify-center gap-2 rounded-xl bg-[#122a51] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#224d8b] disabled:opacity-40";
const inputClass="w-full min-w-0 rounded-xl border border-[#dbe5f0] bg-white px-3.5 py-3 text-sm text-[#142b4e] outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100";
const softCard="rounded-[24px] border border-[#e6edf6] bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.035)] sm:p-6";

type EmbeddedProductCreate={storeId:string;onCreated:(name:string)=>void;onCancel:()=>void};
const EmbeddedProductLayout=({children}:{children:ReactNode;selected:Section;onSelect:(next:Section)=>void;cashier:boolean;showSettings:boolean;showCategories?:boolean;onCategories?:()=>void})=><div className="min-w-0">{children}</div>;

export default function Dukkan(){return <DukkanWorkspace/>;}
export function DukkanWorkspace({embeddedProductCreate}:{embeddedProductCreate?:EmbeddedProductCreate}) {
  const {data:branding}=useBranding();
  const [routePath,navigate]=useLocation();
  const routeSearch=useSearch();
  // Dedicated invoice creation routes within the active tab.
  const standaloneSalesCreate=!embeddedProductCreate&&new URLSearchParams(routeSearch).get("create")==="sale";
  const standalonePurchaseCreate=!embeddedProductCreate&&new URLSearchParams(routeSearch).get("create")==="purchase";
  const standaloneInvoiceCreate=standaloneSalesCreate||standalonePurchaseCreate;
  const newInvoiceFields=():Record<string,string>=>standalonePurchaseCreate?{...purchaseInvoiceNow(),kind:"purchase"}:{date:purchaseInvoiceNow().date,kind:"sale"};
  const b2bInvoiceOrderId=standaloneSalesCreate?new URLSearchParams(routeSearch).get("b2bOrderId")||"":"";
  // A dedicated URL keeps new-product entry separate from the catalog listing.
  const standaloneProductCreate=Boolean(embeddedProductCreate)||routePath.split("?")[0]==="/dukkan/urunler/yeni";
  const WorkspaceLayout=embeddedProductCreate?EmbeddedProductLayout:DukkanWorkspaceLayout;
  const [stores,setStores]=useState<Entry[]>([]);
  const [isAdmin,setIsAdmin]=useState(false);
  const [isSuperAdmin,setIsSuperAdmin]=useState(false);
  const [pdfBusyId,setPdfBusyId]=useState<string|null>(null);
  const [settingsView,setSettingsView]=useState<"general"|"forms"|"mail">("general");
  const [invoiceMail,setInvoiceMail]=useState<{base:string;id:string;kind:"invoice"|"shipment"}|null>(null);
  const [members,setMembers]=useState<Entry[]>([]);
  const [staffCode,setStaffCode]=useState<{username:string;code:string;expiresAt:string;storeId:string}|null>(null);
  const [staffCodeBusy,setStaffCodeBusy]=useState(false);
  const [storeId,setStoreId]=useState(()=>{
    if(embeddedProductCreate)return embeddedProductCreate.storeId;
    const fromUrl=new URLSearchParams(window.location.search).get("storeId");
    if(fromUrl)return fromUrl;
    try{
      const returning=sessionStorage.getItem("dukkan:return-to-products");
      const previous=JSON.parse(sessionStorage.getItem("dukkan:last-product-list")||"null");
      if(returning&&previous?.storeId===returning)return returning;
    }catch{ /* storage unavailable */ }
    return "";
  });
  const [section,setSection]=useState<Section>(()=>{
    const params=new URLSearchParams(window.location.search);
    const tab=params.get("tab")==="sales-drafts"&&params.get("draftKind")==="purchase"?"purchase-drafts":params.get("tab");
    if(standaloneProductCreate)return "products";
    if(standaloneSalesCreate)return "sales";
    if(standalonePurchaseCreate)return "purchases";
    try{
      const returning=sessionStorage.getItem("dukkan:return-to-products");
      const previous=JSON.parse(sessionStorage.getItem("dukkan:last-product-list")||"null");
      if(returning&&previous?.storeId===returning&&
          (!params.get("storeId")||params.get("storeId")===returning)){
        sessionStorage.removeItem("dukkan:return-to-products");
        return "products";
      }
    }catch{ /* use query-string fallback */ }
    return SECTIONS.some(item=>item.key===tab)?tab as Section:"overview";
  });
  const [productToolbar,setProductToolbar]=useState<ProductToolbarState>(()=>{
    try{
      const initialStore=new URLSearchParams(window.location.search).get("storeId")||"";
      return restoreProductToolbar(sessionStorage.getItem("dukkan:products-toolbar:"+initialStore));
    }catch{return {...DEFAULT_PRODUCT_TOOLBAR};}
  });
  const toolbarStore=useRef(new URLSearchParams(window.location.search).get("storeId")||"");
  const [rows,setRows]=useState<Entry[]>([]);
  const [invoiceSearch,setInvoiceSearch]=useState("");
  const [invoiceSearchResult,setInvoiceSearchResult]=useState<{key:string;rows:Entry[]}|null>(null);
  const [invoiceSearchError,setInvoiceSearchError]=useState<{key:string;message:string}|null>(null);
  const [showCategories,setShowCategories]=useState(()=>!embeddedProductCreate&&new URLSearchParams(window.location.search).get("view")==="categories");
  const [selectedCategory,setSelectedCategory]=useState<{key:string;name:string}|null>(null);
  const [categoryDataStore,setCategoryDataStore]=useState("");

  const [parties,setParties]=useState<Entry[]>([]);
  const [products,setProducts]=useState<Entry[]>([]);
  const [productCounts,setProductCounts]=useState<{storeId:string;publishedB2B:number;dukkanTotal:number}|null>(null);
  const [b2bCatalog,setB2bCatalog]=useState<Entry[]>([]);
  const [productImages,setProductImages]=useState<string[]>([]);
  const [publishToB2B,setPublishToB2B]=useState(false);
  const [draggingProductImages,setDraggingProductImages]=useState(false);
  const [processingProductImages,setProcessingProductImages]=useState(false);
  const productImageDragDepth=useRef(0);
  const productImagesInFlight=useRef(false);
  const productImageFileInput=useRef<HTMLInputElement|null>(null);
  const [savedProductSnapshot,setSavedProductSnapshot]=useState<{
    fields:Record<string,string>;images:string[];publishToB2B:boolean;
  }|null>(null);
  const [showProductCopyDialog,setShowProductCopyDialog]=useState(false);
  const [copyProductImages,setCopyProductImages]=useState(false);
  const [editingLoading,setEditingLoading]=useState(false);
  const [banks,setBanks]=useState<Entry[]>([]);
  const [report,setReport]=useState<Entry|null>(null);
  const [reportStoreId,setReportStoreId]=useState("");
  const [draft,setDraft]=useState<Record<string,string>>(()=>standaloneInvoiceCreate?newInvoiceFields():{});
  const [newProductMarkup,setNewProductMarkup]=useState<DukkanMarkupChoice>(null);
  const [newProductCampaignEnabled,setNewProductCampaignEnabled]=useState(false);
  const [newProductCustomMarkup,setNewProductCustomMarkup]=useState("");
  const [newProductVat,setNewProductVat]=useState<ProductVatSettings>({rate:20,purchaseIncludesVat:false});
  const [lines,setLines]=useState<DocLine[]>([{...NEW_LINE}]);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [exportingCari,setExportingCari]=useState<"debt"|"credit"|"combined-pdf"|null>(null);
  const [showForm,setShowForm]=useState(()=>standaloneInvoiceCreate||standaloneProductCreate);
  const [createdInvoiceNumber,setCreatedInvoiceNumber]=useState<string|null>(null);
  const [shippingLabel,setShippingLabel]=useState<{id:string;base:string;mode?:"label"|"freight"}|null>(null);
  const [createdProductName,setCreatedProductName]=useState<string|null>(null);
  const [editingProductId,setEditingProductId]=useState<string|null>(null);
  const [editingPartyId,setEditingPartyId]=useState<string|null>(null);
  const [editingInvoiceId,setEditingInvoiceId]=useState<string|null>(null);
  const [editingInvoiceRevision,setEditingInvoiceRevision]=useState<number|null>(null);
  const [invoiceCopySource,setInvoiceCopySource]=useState<string|null>(null);
  const [cariSearch,setCariSearch]=useState("");
  const [cariFilter,setCariFilter]=useState<"az"|"debtor"|"creditor"|"recent">("az");
  const [selectedCariAction,setSelectedCariAction]=useState<Entry|null>(null);
  const [editingCatalogId,setEditingCatalogId]=useState<string|null>(null);
  const [publishingId,setPublishingId]=useState<string|null>(null);
  const [selectedCariIds,setSelectedCariIds]=useState<Set<string>>(()=>new Set());
  const [bulkCariBusy,setBulkCariBusy]=useState(false);
  useEffect(()=>{setSelectedCariIds(new Set());},[storeId,section]);
  const [selectedProductIds,setSelectedProductIds]=useState<Set<string>>(()=>new Set());
  const [bulkProductBusy,setBulkProductBusy]=useState(false);
  const [productImageQualityBusy,setProductImageQualityBusy]=useState(false);
  const [productImageQualityProgress,setProductImageQualityProgress]=useState<{
    done:number; total:number; fixed:number; skipped:number; failed:number;
  }|null>(null);
  const requestVersion=useRef(0);
  const lastLoadedStore=useRef("");
  const lastCariContext=useRef("");
  const pageCache=useRef<Map<string,Entry[]>>(new Map());
  const [newStoreName,setNewStoreName]=useState("");
  const [showNewStore,setShowNewStore]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const currentStore=stores.find(s=>String(s.id)===storeId);
  const cashier=currentStore?.role==="cashier";
  const base="/api/dukkan/stores/"+encodeURIComponent(storeId);
  const isWriter=currentStore?.role!=="viewer";
  const canManage=currentStore?.role==="owner"||currentStore?.role==="manager";
  const canManageStock=canManage||currentStore?.role==="accountant"||(isAdmin&&currentStore?.role!=="viewer");
  const canAccount=!cashier;
  const isManager=["owner","manager"].includes(String(currentStore?.role));
  const canReviseInvoice=["owner","manager","accountant"].includes(String(currentStore?.role));
  const canAccessSettings=Boolean(currentStore)||isSuperAdmin;
  useEffect(()=>{
    if(section==="settings"&&!canAccessSettings)setSection("overview");
    if((settingsView==="forms"&&!canManage&&!isSuperAdmin)||(settingsView==="mail"&&!canManage))setSettingsView("general");
  },[section,canAccessSettings,settingsView,canManage,isSuperAdmin]);
  const moduleUrl=(next:Section,shop=storeId,category?:{key:string;name:string}|null,view=false)=>{const params=new URLSearchParams({tab:next,storeId:shop});if(next==="products"){if(view)params.set("view","categories");else if(category){params.set("category",category.key);params.set("categoryName",category.name);}}return "/dukkan?"+params.toString();};
  const openNewInvoice=(kind:"sale"|"purchase")=>{if(!storeId||!isWriter||kind==="purchase"&&!canAccount||busy)return;navigate("/dukkan?"+new URLSearchParams({tab:kind==="sale"?"sales":"purchases",storeId,create:kind}).toString());};
  const goModule=(next:Section,shop=storeId,category?:{key:string;name:string}|null,view=false)=>{if(embeddedProductCreate)return;const url=moduleUrl(next,shop,category,view);if(window.location.pathname+window.location.search!==url)navigate(url);};
  useEffect(()=>{
    if(!storeId||toolbarStore.current===storeId)return;
    toolbarStore.current=storeId;
    try{setProductToolbar(restoreProductToolbar(sessionStorage.getItem("dukkan:products-toolbar:"+storeId)));}
    catch{setProductToolbar({...DEFAULT_PRODUCT_TOOLBAR});}
  },[storeId]);
  useEffect(()=>{
    if(!storeId||toolbarStore.current!==storeId)return;
    try{sessionStorage.setItem("dukkan:products-toolbar:"+storeId,JSON.stringify(productToolbar));}
    catch{ /* Filtering works without browser storage. */ }
  },[storeId,productToolbar]);
  const changeToolbar=(changes:Partial<ProductToolbarState>)=>{
    setProductToolbar(current=>({...current,...changes,page:changes.page!==undefined?changes.page:1}));
  };

  useEffect(()=>{
    if(embeddedProductCreate||standaloneProductCreate)return;
    const params=new URLSearchParams(routeSearch),tab=params.get("tab")==="sales-drafts"&&params.get("draftKind")==="purchase"?"purchase-drafts":params.get("tab");
    const next=standaloneSalesCreate?"sales":standalonePurchaseCreate?"purchases":SECTIONS.some(s=>s.key===tab)?tab as Section:"overview";
    setSection(next);
    if(params.get("storeId"))setStoreId(params.get("storeId")!);
    setShowCategories(next==="products"&&params.get("view")==="categories");
    setSelectedCategory(next==="products"&&params.has("category")?{key:categoryKey(params.get("category")),name:groupedCategoryName(params.get("categoryName")||params.get("category"))||"Kategorisiz"}:null);
  },[routeSearch,routePath,standaloneProductCreate,standaloneSalesCreate,standalonePurchaseCreate,embeddedProductCreate?.storeId]);
  useLayoutEffect(()=>{
    if(embeddedProductCreate)return;
    return registerNavigationSnapshot(()=>({storeId,section,productToolbar,cariSearch,cariFilter}));
  },[storeId,section,productToolbar,cariSearch,cariFilter,embeddedProductCreate?.storeId]);
  const loadStores=useCallback(async()=>{
    try {
      const list=await api("/api/dukkan/stores") as Entry[];
      setStores(list);setStoreId(previous=>embeddedProductCreate?(list.some(s=>String(s.id)===embeddedProductCreate.storeId)?embeddedProductCreate.storeId:""):list.some(s=>String(s.id)===previous)?previous:String(list[0]?.id||""));
    }catch(e){setError((e as Error).message);}
  },[embeddedProductCreate?.storeId]);
  useEffect(()=>{void loadStores(); void api("/api/auth/me").then(person=>{setIsAdmin(["super_admin","admin"].includes(person.role));setIsSuperAdmin(person.role==="super_admin");}).catch(()=>{});},[loadStores]);
  const load=useCallback(async()=>{
    if(!storeId)return;
    const request=++requestVersion.current;
    if(section.startsWith("official-"))return;
    const isCurrent=()=>request===requestVersion.current;
    const productPage=section==="products"&&!standaloneProductCreate;
    // The B2B catalog is auto-imported by /data/products; one source of truth.
    const wantsCatalog=false;
    try{
      if(section==="stock"){
        // A dedicated lean endpoint avoids expensive catalog imports, customer
        // balances, bank reports and invoice queries on stock-page transitions.
        const stockProducts=await api(base+"/stock-products");
        if(isCurrent()){
          setProducts(Array.isArray(stockProducts)?stockProducts:[]);
          setError("");
        }
        return;
      }
      // One atomic list update: never briefly replace the full product list with
      // only local products during the 10-second background refresh.
      const needsProducts=["sales","purchases","orders"].includes(section)||productPage;
      const needsParties=["parties","suppliers","sales","purchases","orders","instruments","reports"].includes(section);
      const needsBanks=!cashier&&["banks","parties","suppliers"].includes(section);
      const needsReport=!cashier&&["overview","reports"].includes(section);
      const resource:Record<Section,string|null>={
        overview:"invoices",sales:"invoices","sales-drafts":null,purchases:"invoices","purchase-drafts":null,products:null,stock:null,
        "official-sales":null,"official-purchases":null,"official-stock":null,orders:"orders",instruments:"instruments",banks:"bank-movements",
        parties:"parties",suppliers:"parties",logistics:null,freight:null,cargo:null,reports:null,settings:null
      };
      // All visible resources load in parallel. Unrelated heavy product, bank and
      // cari queries are not awaited when entering another module.
      const [partiesResult,productsResult,banksResult,reportResult,catalogOutcome,summaryOutcome,
        resourceResult,membersResult]=await Promise.all([
        needsParties?api(base+"/data/parties"):Promise.resolve(null),
        needsProducts?api(base+"/data/products"+(productPage?"?includeArchived=1":"")):Promise.resolve(null),
        needsBanks?api(base+"/data/banks"):Promise.resolve(null),
        needsReport?api(base+"/report"):Promise.resolve(null),
        wantsCatalog
          ? api(base+"/catalog/b2b").then(value=>({value,error:""}))
            .catch(error=>({value:null,error:(error as Error).message}))
          : Promise.resolve({value:[],error:""}),
        productPage?api(base+"/catalog/summary").catch(()=>null):Promise.resolve(null),
        resource[section]?api(base+"/data/"+resource[section]):Promise.resolve([]),
        section==="settings"&&canManage?api(base+"/members"):Promise.resolve([]),
      ]);
      if(!isCurrent())return;
      const catalog=Array.isArray(catalogOutcome.value)?catalogOutcome.value:[] as Entry[];
      const warning=wantsCatalog&&catalogOutcome.error
        ? "B2B kataloğunun bağlantısı geçici olarak kesildi: "+catalogOutcome.error+
          ". Son başarılı liste korunuyor."
        : "";
      const result=Array.isArray(resourceResult)?resourceResult as Entry[]:[];
      setMembers(Array.isArray(membersResult)?membersResult:[]);
      if(!isCurrent())return;
      const sameStore=lastLoadedStore.current===storeId;
      if(Array.isArray(partiesResult))setParties(partiesResult);
      if(Array.isArray(banksResult))setBanks(banksResult);
      if(reportResult!==null){setReport(reportResult);setReportStoreId(storeId);}
      if(Array.isArray(productsResult))setProducts(productsResult);
      if(summaryOutcome && Number.isFinite(summaryOutcome.publishedB2B) && Number.isFinite(summaryOutcome.dukkanTotal)){
        setProductCounts({storeId,publishedB2B:summaryOutcome.publishedB2B,dukkanTotal:summaryOutcome.dukkanTotal});
      }
      setB2bCatalog(current=>warning&&sameStore?current:catalog);
      const previous=pageCache.current.get(storeId+":"+section)||[];
      const nextRows=section==="products"?[
        ...(Array.isArray(productsResult)?productsResult:[]).map((item:Entry)=>({...item,_source:"dukkan"})),
        ...(warning&&sameStore?previous.filter(item=>item._source==="b2b"):
          catalog.map((item:Entry)=>({...item,id:"b2b-"+item.id,_b2bId:String(item.id),
            _source:"b2b",sale_price:item.price,stock:item.stock}))),
      ]:result;
      pageCache.current.set(storeId+":"+section,nextRows);
      setRows(nextRows);
      if(section==="products")setCategoryDataStore(storeId);
      lastLoadedStore.current=storeId;
      setError(warning);
    }catch(e){
      if(isCurrent())setError("Ürünler yenilenemedi; son liste korunuyor. "+(e as Error).message);
    }
  },[base,storeId,section,cashier,canManage]);
  // Switching back to an already opened module shows its last rows immediately,
  // while the fresh request updates them without a blocking full-page loader.
  useEffect(()=>{
    const stored=pageCache.current.get(storeId+":"+section);
    if(stored&&section!=="stock")setRows(stored);
  },[storeId,section]);
  useEffect(()=>{
    void load();
    return()=>{ requestVersion.current++; };
  },[load,refresh]);
  useEffect(()=>{
    const creating=(section==="sales"&&standaloneSalesCreate)||(section==="purchases"&&standalonePurchaseCreate);
    const context=storeId+":"+section+(creating?":create":"");
    // React StrictMode may re-run mount effects: preserve restored filters on the second run.
    if(lastCariContext.current===context)return;
    lastCariContext.current=context;
    setInvoiceSearch("");setInvoiceSearchResult(null);setInvoiceSearchError(null);
    setDraft(creating?newInvoiceFields():{});setNewProductMarkup(null);setNewProductCustomMarkup("");setLines([{...NEW_LINE}]);
    setShowForm(creating||(standaloneProductCreate&&section==="products"));
    setEditingInvoiceId(null);setEditingInvoiceRevision(null);setInvoiceCopySource(null);
    setCreatedInvoiceNumber(null);setCreatedProductName(null);
    setEditingProductId(null);setEditingCatalogId(null);setEditingPartyId(null);
    // Restore the exact customer/supplier filter used before entering a cari card.
    let restored=false;
    try{
      const last=JSON.parse(sessionStorage.getItem("dukkan:last-cari-list")||"null");
      if(["parties","suppliers"].includes(section)&&storeId&&
          sessionStorage.getItem("dukkan:return-to-cari")==="1"&&
          last?.storeId===storeId&&last?.section===section){
        setCariSearch(typeof last.search==="string"?last.search:"");
        setCariFilter(["az","debtor","creditor","recent"].includes(last.filter)?last.filter:"az");
        sessionStorage.removeItem("dukkan:return-to-cari");
        sessionStorage.setItem("dukkan:restore-cari-scroll","1");
        restored=true;
      }
    }catch{ /* storage may be unavailable */ }
    if(!restored){setCariSearch("");setCariFilter("az");}
    setProductImages([]);setPublishToB2B(false);
    setSavedProductSnapshot(null);setShowProductCopyDialog(false);setCopyProductImages(false);
    setDraggingProductImages(false);productImageDragDepth.current=0;
  },[section,storeId,standaloneSalesCreate,standalonePurchaseCreate]);
  const pendingScroll=useRef<number|null>(null);
  useEffect(()=>{
    if(embeddedProductCreate)return;
    const snap=readNavigationSnapshot<{storeId:string;section:Section;productToolbar:ProductToolbarState;cariSearch:string;cariFilter:"az"|"debtor"|"creditor"|"recent"}>();
    if(snap?.value?.storeId===storeId&&snap.value.section===section){
      if(section==="products")setProductToolbar(snap.value.productToolbar);
      if(section==="parties"||section==="suppliers"){setCariSearch(snap.value.cariSearch);setCariFilter(snap.value.cariFilter);}
      pendingScroll.current=snap.scroll;
    }else pendingScroll.current=null;
  },[routePath,routeSearch,section,storeId]);
  useEffect(()=>{
    if(pendingScroll.current===null)return;
    const target=pendingScroll.current;
    const frame=requestAnimationFrame(()=>{const el=document.querySelector<HTMLElement>('[data-dukkan-scroll="main"]');if(el){el.scrollTop=target;if(el.scrollTop>=target-2)pendingScroll.current=null;}});
    return()=>cancelAnimationFrame(frame);
  },[routeSearch,section,storeId,rows.length,productToolbar.page]);
  // Store-manager accounts reuse the same Dukkan component across SPA paths.
  // React to route changes instead of relying solely on mount-time state.
  useEffect(()=>{
    if(standaloneProductCreate){
      setSection("products");
      setShowForm(true);
      setCreatedProductName(null);
      setSavedProductSnapshot(null);setShowProductCopyDialog(false);
      setDraft({});
      setNewProductCampaignEnabled(false);
      setProductImages([]);
      setPublishToB2B(false);
      setError("");setNotice("");
    }else if(section==="products"){
      setShowForm(false);
    }
  },[standaloneProductCreate]);
  useEffect(()=>{
    if(embeddedProductCreate||!standaloneProductCreate||!storeId)return;
    try{
      const raw=sessionStorage.getItem("dukkan:new-product-ai-draft");
      if(!raw)return;
      const prepared=JSON.parse(raw) as {storeId:string;fields:Record<string,string>};
      if(prepared.storeId!==storeId)return;
      sessionStorage.removeItem("dukkan:new-product-ai-draft");
      setDraft(prepared.fields);setShowForm(true);
      setNotice("AI ürün taslağı hazır. Bilgileri ve ürün görsellerini kontrol ederek kaydedin.");
    }catch{ /* manual product creation remains available */ }
  },[standaloneProductCreate,storeId]);
  // The database bridge writes synchronously; refresh open catalog views so changes
  // made on a second device or in B2B appear without a full page reload.
  useEffect(()=>{
    if(section!=="products"||!storeId||showForm)return;
    const timer=window.setInterval(()=>setRefresh(value=>value+1),10000);
    const onFocus=()=>setRefresh(value=>value+1);
    window.addEventListener("focus",onFocus);
    return()=>{window.clearInterval(timer);window.removeEventListener("focus",onFocus);};
  },[section,storeId,showForm]);

  useEffect(()=>{
    if(section!=="products"||!rows.length)return;
    try{
      if(sessionStorage.getItem("dukkan:restore-scroll")!=="1")return;
      const last=JSON.parse(sessionStorage.getItem("dukkan:last-product-list")||"null");
      if(last?.storeId!==storeId)return;
      const scroll=Number(last.scroll);
      if(!Number.isFinite(scroll))return;
      sessionStorage.removeItem("dukkan:restore-scroll");
      requestAnimationFrame(()=>{
        const container=document.querySelector<HTMLElement>("[data-dukkan-scroll]");
        if(container)container.scrollTop=Math.max(0,scroll);
      });
    }catch{ /* ignore stale navigation state */ }
  },[storeId,section,rows.length]);
  useEffect(()=>{
    if(!["parties","suppliers"].includes(section)||!storeId||!rows.length)return;
    try{
      if(sessionStorage.getItem("dukkan:restore-cari-scroll")!=="1")return;
      const last=JSON.parse(sessionStorage.getItem("dukkan:last-cari-list")||"null");
      if(last?.storeId!==storeId||last?.section!==section)return;
      const scroll=Number(last.scroll);
      sessionStorage.removeItem("dukkan:restore-cari-scroll");
      if(!Number.isFinite(scroll))return;
      requestAnimationFrame(()=>{
        const container=document.querySelector<HTMLElement>("[data-dukkan-scroll]");
        if(container)container.scrollTop=Math.max(0,scroll);
      });
    }catch{ /* ignore stale navigation state */ }
  },[storeId,section,rows.length]);
  const partyOpts=parties.map(v=>({value:String(v.id),label:v.name+" (#"+v.id+")"}));
  const productOpts=products.map(v=>({value:String(v.id),label:v.name+" · "+v.sku+" · stok "+v.stock}));
  const bankOpts=banks.map(v=>({value:String(v.id),label:v.name+" · "+currency(v.balance)}));
  const fields:Field[]=useMemo(()=>{
    const party={key:"partyId",label:"Cari Hesap",type:"select" as const,options:partyOpts,required:true};
    const product={key:"productId",label:"Ürün",type:"select" as const,options:productOpts,required:true};
    const bank={key:"bankId",label:"Banka",type:"select" as const,options:bankOpts,required:true};
    switch(section){
      case "products":return [{key:"name",label:"Ürün Adı",required:true},{key:"sku",label:"Stok Kodu",required:true},
        {key:"barcode",label:"Barkod"},{key:"brand",label:"Marka"},{key:"category",label:"Kategori"},
        ...(editingCatalogId?[{key:"stock",label:"B2B Stok Adedi",type:"number" as const,required:true}]:
          [{key:"unit",label:"Birim"},{key:"purchasePrice",label:"Alış Fiyatı",type:"number" as const}]),
        {key:"salePrice",label:"Satış Fiyatı",type:"number"},
        ...(!editingCatalogId&&!editingProductId
          ?[{key:"stock",label:"Stok Adedi (Açılış)",type:"number" as const}]
          :[]),
        {key:"unitsPerBox",label:"Koli İçi Adet",type:"number"},
        {key:"minOrderQty",label:"Minimum Koli",type:"number"},
        {key:"description",label:"Ürün Açıklaması"}];
      case "parties":case "suppliers":return [
        {key:"name",label:"Firma / Kişi Adı",required:true},
        {key:"type",label:"Cari Tipi",type:"select",required:true,options:[
          {value:"customer",label:"Müşteri"},{value:"supplier",label:"Tedarikçi"},
          ...(editingPartyId&&draft.type==="both"?[{value:"both",label:"Müşteri / Tedarikçi (eski kayıt)"}]:[])
        ]},
        {key:"sourceCariNo",label:"Cari No"},{key:"accountCode",label:"Hesap Kodu"},
        {key:"city",label:"İl"},{key:"taxNumber",label:"Vergi Numarası"},
        {key:"phone",label:"Telefon"},{key:"email",label:"E-posta"},{key:"specialCode",label:"Özel Kod"}
      ];
      case "stock":return [product,{key:"delta",label:"Stok Değişimi (+/-)",type:"number",required:true},{key:"note",label:"Açıklama"}];
      case "sales":case "purchases":return [party,{key:"date",label:"Fatura Tarihi",type:"date",required:true},...(section==="purchases"?[{key:"time",label:"Fatura Saati",type:"time" as const}]:[]),{key:"kind",label:"İşlem Türü",type:"select",options:section==="sales"?(cashier?[{value:"sale",label:"Satış faturası"}]:[{value:"sale",label:"Satış faturası"},{value:"sale_return",label:"Satış iadesi"}]):[{value:"purchase",label:"Alış faturası"},{value:"purchase_return",label:"Alış iadesi"}]}];
      case "orders":return [party,{key:"number",label:"Sipariş Numarası",required:true},{key:"kind",label:"Sipariş Tipi",type:"select",options:cashier?[{value:"sale",label:"Müşteri siparişi"}]:[{value:"sale",label:"Müşteri siparişi"},{value:"purchase",label:"Tedarikçi siparişi"}]}];
      case "instruments":return [party,{key:"kind",label:"Tür",type:"select",options:[{value:"cheque",label:"Çek"},{value:"promissory",label:"Senet"}]},{key:"direction",label:"Yön",type:"select",options:[{value:"received",label:"Alınan"},{value:"issued",label:"Verilen"}]},{key:"number",label:"Belge Numarası",required:true},{key:"amount",label:"Tutar (TL)",type:"number",required:true},{key:"dueDate",label:"Vade",type:"date",required:true},{key:"note",label:"Açıklama"}];
      case "banks":return [bank,{key:"type",label:"İşlem",type:"select",options:[{value:"deposit",label:"Para girişi"},{value:"withdrawal",label:"Para çıkışı"}]},{key:"amount",label:"Tutar (TL)",type:"number",required:true},{key:"note",label:"Açıklama"}];
      default:return [];
    }
  },[section,parties,products,banks,cashier,editingCatalogId,editingProductId,editingPartyId,draft.type]);

  const applyAiDocument=(extracted:AiDocumentDraft)=>{
    const data={...extracted.fields};
    if(section==="parties"){
      const profile={
        ...data,
        name:data.partyName||data.name||"",
        type:"customer",
        sourceCariNo:data.sourceCariNo||data.accountCode||"",
        taxNumber:data.partyTaxNumber||data.taxNumber||"",
      };
      try{
        sessionStorage.setItem("dukkan:new-cari-ai-draft",
          JSON.stringify({storeId,profile}));
      }catch{ /* user can still complete the form manually */ }
      navigate("/dukkan/cariler/new?storeId="+encodeURIComponent(storeId)+
        "&from=parties");
      return;
    }
    if(section==="sales"){data.kind=["sale","sale_return"].includes(data.kind)?data.kind:"sale";data.date=data.date||purchaseInvoiceNow().date;}
    if(section==="purchases"){
      data.kind=["purchase","purchase_return"].includes(data.kind)?data.kind:"purchase";
      const now=purchaseInvoiceNow();
      data.date=data.date||now.date;
      data.time=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.time||"")?data.time:(data.date===now.date?now.time:"");
    }
    if(section==="products"&&extracted.products.length===1)Object.assign(data,extracted.products[0]);
    if(section==="products"&&!standaloneProductCreate){
      try{sessionStorage.setItem("dukkan:new-product-ai-draft",JSON.stringify({storeId,fields:data}));}
      catch{ /* no persistence needed when browser storage is unavailable */ }
      navigate("/dukkan/urunler/yeni?storeId="+encodeURIComponent(storeId));
      return;
    }
    setDraft(data);
    if(section==="products"){setNewProductMarkup(null);setNewProductCustomMarkup("");setNewProductCampaignEnabled(false);}
    if(["sales","purchases"].includes(section)){
      setLines(extracted.lines.length?extracted.lines.map(item=>({
        productId:item.productId||"",quantity:normalizeInvoiceQuantity(item.quantity)||"1",unitPrice:item.unitPrice||"0",taxRate:item.taxRate||"20"
      })):[{...NEW_LINE}]);
    }
    setEditingProductId(null);setEditingCatalogId(null);setEditingPartyId(null);
    setEditingInvoiceId(null);setEditingInvoiceRevision(null);setInvoiceCopySource(null);
    if(section==="products"){setProductImages([]);setPublishToB2B(false);}
    setShowForm(true);
    setNotice("AI taslağı hazır. Belge alanlarını ve eşleşmeyen kayıtları kontrol edip Kaydet ve İşle düğmesine basın.");
    setError("");
  };
  // Prices of a Dükkan product sit in their own box on the right of the form.
  const productPriceBox=section==="products"&&!editingCatalogId;
  const put=(k:string,v:string)=>{
    if(section==="products"&&k==="salePrice")setNewProductMarkup(null);
    setDraft(d=>section==="products"
      ?updateDukkanNewProductPrice(d,k,v,newProductMarkup,newProductCustomMarkup,newProductVat)
      :{...d,[k]:v});
  };
  const changeNewProductVat=(vat:ProductVatSettings)=>{
    setNewProductVat(vat);
    setDraft(d=>applyDukkanNewProductMarkup(d,newProductMarkup,newProductCustomMarkup,vat));
  };
  const selectNewProductMarkup=(selection:Exclude<DukkanMarkupChoice,null>)=>{
    setNewProductMarkup(selection);
    setDraft(d=>applyDukkanNewProductMarkup(d,selection,newProductCustomMarkup,newProductVat));
  };
  const changeNewProductCustomMarkup=(value:string)=>{
    setNewProductCustomMarkup(value);
    setNewProductMarkup("custom");
    setDraft(d=>applyDukkanNewProductMarkup(d,"custom",value,newProductVat));
  };
  const saveDraftInvoice=async()=>{
    if(!storeId||busy||!isWriter||!["sales","purchases"].includes(section)||editingInvoiceId||(section==="purchases"&&!canAccount))return;
    setBusy(true);setError("");setNotice("");
    try{
      const payload={kind:section==="purchases"?"purchase":"sale",partyId:draft.partyId?Number(draft.partyId):null,partyHint:"",date:draft.date||purchaseInvoiceNow().date,shippingType:draft.shippingType||"",shippingCarrierName:draft.shippingCarrierName||null,...shippingCostFormPayload(section==="purchases"?"purchase":"sale",draft.shippingType,draft.shippingCostPayer,draft.shippingCostAmount),freightCompanyId:section==="sales"&&String(draft.shippingType||"").trim().toLocaleLowerCase("tr-TR")==="ambar"&&draft.freightCompanyId?Number(draft.freightCompanyId):null,packageCount:draft.shippingType&&draft.packageCount?Number(draft.packageCount):null,lines:lines.filter(l=>l.productId||Number(l.unitPrice||0)!==0||Number(l.quantity||1)!==1).map(l=>({productId:l.productId?Number(l.productId):null,sourceLabel:String(products.find(p=>String(p.id)===l.productId)?.name||""),quantity:Number(l.quantity),unitPrice:Number(l.unitPrice),taxRate:Number(l.taxRate)}))};
      if(draft.kind&&draft.kind!==payload.kind)throw Error("Taslak kaydı normal alış veya satış faturaları için kullanılabilir.");
      await api(base+"/sales-drafts",{method:"POST",body:JSON.stringify(payload)});
      setShowForm(false);setDraft({});setLines([{...NEW_LINE}]);
      setNotice("Taslak kaydedildi. Stok ve cari hareketleri oluşturulmadı.");
      goModule(section==="purchases"?"purchase-drafts":"sales-drafts");
    }catch(error){setError((error as Error).message);}finally{setBusy(false);}
  };
  const onSubmit=async(e:FormEvent)=>{
    e.preventDefault();if(embeddedProductCreate)e.stopPropagation();if(!storeId||busy||(embeddedProductCreate&&!canManage))return;
    const printShipping=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("data-shipping-print")==="yes";
    setBusy(true);setError("");setNotice("");
    try{
      const body:Entry={...draft};
      let path="";
      if(section==="sales"||section==="purchases"){
        if(body.shippingType&&(!Number.isInteger(Number(body.packageCount))||Number(body.packageCount)<1||Number(body.packageCount)>999999))throw new Error("Toplam koli miktarını girin.");
        if(!parties.some(p=>String(p.id)===String(body.partyId)))throw new Error("Fatura için cari hesap seçin.");
        if(lines.some(l=>!products.some(p=>String(p.id)===l.productId)))throw new Error("Her fatura kalemi için listeden ürün seçin.");
        body.packageCount=body.shippingType&&body.packageCount?Number(body.packageCount):null;
        body.freightCompanyId=section==="sales"&&String(body.shippingType||"").trim().toLocaleLowerCase("tr-TR")==="ambar"&&body.freightCompanyId?Number(body.freightCompanyId):null;
        if(section==="sales"&&body.kind!=="sale_return"&&String(body.shippingType||"").trim().toLocaleLowerCase("tr-TR")==="ambar"&&!body.freightCompanyId)throw Error("Gönderim için kayıtlı ambar firması seçin.");
        path="/invoices";body.kind=body.kind||(section==="sales"?"sale":"purchase");Object.assign(body,shippingCostFormPayload(body.kind,body.shippingType,draft.shippingCostPayer,draft.shippingCostAmount,!editingInvoiceId));
        if(section==="sales"&&!editingInvoiceId)body.date=body.date||purchaseInvoiceNow().date;
        if(section==="purchases"){body.date=body.date||purchaseInvoiceNow().date;if(!body.time)delete body.time;}
        if(section==="sales"&&editingInvoiceId)body.expectedRevision=editingInvoiceRevision;
        else body.requestKey=globalThis.crypto.randomUUID();
        body.lines=lines.map(l=>({productId:Number(l.productId),quantity:Number(l.quantity),unitPrice:Number(l.unitPrice),taxRate:Number(l.taxRate)}));
      }else if(section==="orders"){
        path="/orders";body.kind=body.kind||"sale";
        body.lines=lines.map(l=>({productId:Number(l.productId),quantity:Number(l.quantity),unitPrice:Number(l.unitPrice),taxRate:0}));
      }else if(section==="products"){
        if(productImagesInFlight.current||processingProductImages)
          throw new Error("Görseller hazırlanırken ürün kaydedilemez. Lütfen yükleme bitsin.");
        path="/products";body.images=productImages;body.publishB2B=publishToB2B;
        if(newProductCampaignEnabled&&(draft.campaignPrice==null||draft.campaignPrice.trim()===""))
          throw new Error("Kampanya fiyatını girin veya kampanyayı kaldırın.");
        body.campaignPrice=newProductCampaignEnabled?Number(draft.campaignPrice):null;
        body.unitsPerBox=Number(draft.unitsPerBox||1);body.minOrderQty=Number(draft.minOrderQty||1);
        if(editingCatalogId)body.stock=Number(draft.stock);
        else if(!editingProductId)body.stock=draft.stock===""||draft.stock===undefined?0:Number(draft.stock);
        if(publishToB2B&&!productImages.length)throw new Error("B2B'de yayınlamak için önce ürün görseli ekleyin.");
      }
      else if(section==="parties"||section==="suppliers"){path="/parties";body.type=body.type||(section==="suppliers"?"supplier":"customer");}
      else if(section==="stock")path="/stock-movements";
      else if(section==="instruments"){path="/instruments";body.kind=body.kind||"cheque";body.direction=body.direction||"received";}
      else if(section==="banks"){path="/bank-movements";body.type=body.type||"deposit";}
      else return;
      const editing=(section==="products"&&Boolean(editingProductId||editingCatalogId))||
        ((section==="parties"||section==="suppliers")&&Boolean(editingPartyId))||
        (section==="sales"&&Boolean(editingInvoiceId));
      const url=editingCatalogId
        ? base+"/catalog/b2b/"+encodeURIComponent(editingCatalogId)
        : section==="sales"&&editingInvoiceId
          ? base+"/invoices/"+encodeURIComponent(editingInvoiceId)
          : base+path+(editingProductId?"/"+editingProductId:editingPartyId?"/"+editingPartyId:"");
      const saved=await api(url,{method:editing?"PATCH":"POST",body:JSON.stringify(body)});
      if(printShipping&&saved.shipping_type&&saved.id)setShippingLabel({id:String(saved.id),base});
      if(standaloneInvoiceCreate&&["sales","purchases"].includes(section))setCreatedInvoiceNumber(String(saved.invoice_no||"Fatura"));
      if(embeddedProductCreate&&section==="products"){embeddedProductCreate.onCreated(String(saved.name||draft.name||""));return;}
       if(standaloneProductCreate&&section==="products"){
        setCreatedProductName(String(saved.name||draft.name||"Ürün"));
        setSavedProductSnapshot({fields:{...draft},images:[...productImages],publishToB2B});
      }
      setNotice("İşlem başarıyla kaydedildi. Tüm cihazlardaki ortak veritabanına işlendi."+
        (section==="products"?(publishToB2B?" Ürün Çalışkan B2B'de yayına alındı.":" Ürün B2B taslağına kaydedildi; henüz yayında değil."):"")+
        ((section==="sales"||section==="purchases")?" Fatura numarası: "+saved.invoice_no:""));
      setEditingProductId(null);setEditingCatalogId(null);setEditingPartyId(null);
      setEditingInvoiceId(null);setEditingInvoiceRevision(null);setInvoiceCopySource(null);
      setShowForm(false);setDraft({});setNewProductMarkup(null);setNewProductCustomMarkup("");setNewProductCampaignEnabled(false);setProductImages([]);setPublishToB2B(false);setLines([{...NEW_LINE}]);setRefresh(x=>x+1);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const editCari=(item:Entry)=>{
    if(!isWriter||!canAccount||!storeId||!item.id)return;
    const backRoute="/dukkan?tab="+section+"&storeId="+encodeURIComponent(storeId);
    const scroll=document.querySelector<HTMLElement>("[data-dukkan-scroll]")?.scrollTop||0;
    try{
      sessionStorage.setItem("dukkan:last-cari-list",JSON.stringify({
        storeId,section,search:cariSearch,filter:cariFilter,scroll,route:backRoute
      }));
      sessionStorage.setItem("dukkan:return-to-cari","1");
    }catch{ /* deep link works without session storage */ }
    // Ensure the browser Back button restores the same list, even if the tab was switched without a URL change.
    if(window.location.pathname==="/dukkan")
      window.history.replaceState(window.history.state,"",backRoute);
    navigate("/dukkan/cariler/"+encodeURIComponent(String(item.id))+
      "?storeId="+encodeURIComponent(storeId)+"&from="+section);
  };
  const editProduct=(item:Entry)=>{
    if(!canManage||item._source==="b2b")return;
    const scroll=document.querySelector<HTMLElement>("[data-dukkan-scroll]")?.scrollTop||0;
    const backRoute=moduleUrl("products",storeId,selectedCategory);
    try{
      sessionStorage.setItem("dukkan:last-product-list",JSON.stringify({
        route:backRoute,storeId,scroll,productId:String(item.id),
      }));
      sessionStorage.setItem("dukkan:return-to-products",storeId);
      sessionStorage.setItem("dukkan:restore-scroll","1");
    }catch{ /* navigation works even if browser storage is disabled */ }
    // Browser Back also needs the same tab/store route as the editor's back button.
    if(window.location.pathname==="/dukkan"){
      window.history.replaceState(window.history.state,"",backRoute);
    }
    navigate("/dukkan/urunler/"+encodeURIComponent(String(item.id))+
      "?storeId="+encodeURIComponent(storeId));
  };
  const togglePublication=async(item:Entry,requested?:boolean)=>{
    if(!canManage||publishingId||bulkProductBusy)return;
    const global=item._source==="b2b";
    if(global&&(!isAdmin||item.linked_to_store))return;
    const published=global?item.is_active!==false:Boolean(item.publish_b2b);
    const nextPublished=requested??!published;
    if(nextPublished===published)return;
    const target=global?String(item._b2bId):String(item.id);
    const key=(global?"b2b:":"dukkan:")+target;
    setPublishingId(key);setError("");setNotice("");
    try{
      const endpoint=global
        ? base+"/catalog/b2b/"+encodeURIComponent(target)+"/publication"
        : base+"/products/"+encodeURIComponent(target)+"/publication";
      await api(endpoint,{method:"PATCH",body:JSON.stringify({published:nextPublished})});
      // Reflect the committed state without waiting for the next polling cycle.
      setRows(current=>current.map(entry=>entry.id===item.id&&entry._source===item._source
        ? {...entry,[global?"is_active":"publish_b2b"]:nextPublished}:entry));
      setB2bCatalog(current=>global?current.map(entry=>String(entry.id)===target
        ? {...entry,is_active:nextPublished}:entry):current);
      setNotice(item.name+" B2B'de "+(nextPublished?"yayına alındı.":"yayından kaldırıldı."));
      setRefresh(value=>value+1);
    }catch(e){setError((e as Error).message);}
    finally{setPublishingId(null);}
  };
  // Selections are scoped to the visible page and reset on navigation/filter changes.
  useEffect(()=>setSelectedProductIds(new Set()),[
    storeId,section,productToolbar.search,productToolbar.source,productToolbar.stock,
    productToolbar.publication,productToolbar.visibility,productToolbar.sort,
    productToolbar.page,productToolbar.pageSize
  ]);
  const autoFitProductImages=async()=>{
    if(!canManage||productImageQualityBusy)return;
    const containsApricot=(item:Entry)=>{
      return ["name","sku","brand","category","description","collection_name"]
        .some(key=>String(item[key]??"").toLocaleLowerCase("tr-TR").includes("apricot"));
    };
    const candidates=rows.filter(item=>
      item._source==="dukkan"&&
      !item.archived_at&&
      !item.deleted_at&&
      !containsApricot(item)&&
      typeof item.image_url==="string"&&
      String(item.image_url).trim().length>0
    );
    if(!candidates.length){
      setNotice("Düzeltilmesi gereken ürün görseli bulunamadı. Apricot ürünleri özellikle kapsam dışında bırakıldı.");
      return;
    }
    if(!window.confirm(
      candidates.length+" ürün görseli taranacak. Küçük ürünler kırpılıp 1600×1600 beyaz zemine net biçimde yerleştirilecek; görsele yeni yazı veya etiket eklenmeyecek. Apricot ürünlerine dokunulmayacak. Devam edilsin mi?"
    ))return;

    setProductImageQualityBusy(true);
    setProductImageQualityProgress({done:0,total:candidates.length,fixed:0,skipped:0,failed:0});
    setError("");
    setNotice("");

    let cursor=0;
    let done=0;
    let fixed=0;
    let skipped=0;
    let failed=0;
    const failures:string[]=[];
    const publishProgress=()=>{
      setProductImageQualityProgress({done,total:candidates.length,fixed,skipped,failed});
    };
    const worker=async()=>{
      while(true){
        const index=cursor++;
        if(index>=candidates.length)return;
        const item=candidates[index];
        try{
          const normalized=await normalizeProductImageUrl(String(item.image_url));
          if(normalized.changed){
            await api(base+"/products/"+encodeURIComponent(String(item.id))+"/thumbnail",{
              method:"PATCH",
              body:JSON.stringify({image:normalized.dataUrl}),
            });
            fixed++;
          }else{
            skipped++;
          }
        }catch(error){
          failed++;
          if(failures.length<5)failures.push(String(item.name||item.sku||item.id)+": "+(error as Error).message);
        }finally{
          done++;
          if(done===candidates.length||done%5===0)publishProgress();
        }
      }
    };

    await Promise.all(Array.from(
      {length:Math.min(4,candidates.length)},
      ()=>worker(),
    ));
    setProductImageQualityBusy(false);
    setProductImageQualityProgress({done,total:candidates.length,fixed,skipped,failed});
    setRefresh(value=>value+1);
    setNotice(
      fixed+" ürün görseli 1600×1600 olarak düzeltildi; "+
      skipped+" ürün zaten uygun olduğu için değiştirilmedi."+
      (failed?" "+failed+" ürün atlandı.":"")
    );
    if(failures.length){
      setError("Görsel düzeltilemeyen ilk ürünler: "+failures.join(" | "));
    }
  };
  const bulkProductAction=async(action:"publish"|"unpublish"|"archive"|"restore"|"delete"|"backorder_on"|"backorder_off")=>{
    if(!canManage||bulkProductBusy||publishingId||!selectedProductIds.size)return;
    const ids=[...selectedProductIds].map(Number);
    if(ids.some(x=>!Number.isSafeInteger(x)||x<=0)||ids.length>100){
      setError("Bir seferde en fazla 100 mağaza ürünü seçebilirsiniz.");return;
    }
    const explanations={
      publish:"B2B'de yayınla",unpublish:"B2B'de yayından kaldır (ürünler ve stoklar korunur)",archive:"arşivle ve B2B'de yayından kaldır",
      restore:"arşivden çıkar (yayınlamadan)",delete:"sil",backorder_on:"stok tükendiğinde de siparişe aç",backorder_off:"stok yokken siparişe kapat"
    };
    const selectedProducts=rows.filter(item=>item._source!=="b2b"&&selectedProductIds.has(String(item.id)));
    const withStock=selectedProducts.filter(item=>Number(item.stock||0)!==0).length;
    const prompt=action==="delete"
      ?ids.length+" ürünü aktif katalogdan kaldırmak istiyor musunuz?"+
        " Ürün kartları gizlenir, B2B yayını kapatılır. Faturalar, stok hareketleri ve geçmiş kayıtlar korunur."+
        (withStock?" DİKKAT: "+withStock+" seçili ürünün stok miktarı sıfır değil; miktar silinmeyecek ancak ürün aktif stok listesinde görünmeyecektir.":"")
      :ids.length+" ürünü "+explanations[action]+"?";
    if(!window.confirm(prompt))return;
    setBulkProductBusy(true);setError("");setNotice("");
    try{
      const result=await api(base+"/products/bulk",{method:"POST",body:JSON.stringify({ids,action})});
      const results={publish:"B2B'de yayınlandı",unpublish:"B2B'de yayından kaldırıldı",archive:"arşivlendi",restore:"arşivden çıkarıldı",delete:"silindi",backorder_on:"stoksuz siparişe açıldı",backorder_off:"stoksuz siparişe kapatıldı"};
      if(action==="unpublish")setRows(current=>current.map(entry=>entry._source!=="b2b"&&ids.includes(Number(entry.id))?{...entry,publish_b2b:false}:entry));
      setSelectedProductIds(new Set());
      setNotice(String(result.affected)+" ürün "+results[action]+
        (action==="delete"?" (geçmiş fatura ve stok kayıtları korundu).":""));
      setRefresh(v=>v+1);
    }catch(e){setError((e as Error).message);}
    finally{setBulkProductBusy(false);}
  };
  const addProductImages=async(files:File[])=>{
    if(!files.length||productImagesInFlight.current||busy)return;
    productImagesInFlight.current=true;
    setProcessingProductImages(true);setError("");
    try{
      if(files.some(f=>!["image/jpeg","image/png","image/webp"].includes(f.type)))
        throw new Error("Yalnızca PNG, JPG ve WebP görseller desteklenir.");
      if(productImages.length+files.length>6)
        throw new Error("En fazla 6 ürün görseli yükleyebilirsiniz.");
      const images:string[]=[];
      for(const file of files)images.push(await fileToProductDataUrl(file));
      setProductImages(current=>[...current,...images].slice(0,6));
    }catch(e){setError((e as Error).message);}
    finally{productImagesInFlight.current=false;setProcessingProductImages(false);}
  };
  const productImagesDragEnter=(event:DragEvent<HTMLDivElement>)=>{
    event.preventDefault();event.stopPropagation();
    if(!Array.from(event.dataTransfer.types).includes("Files"))return;
    productImageDragDepth.current+=1;setDraggingProductImages(true);
  };
  const productImagesDragOver=(event:DragEvent<HTMLDivElement>)=>{
    event.preventDefault();event.stopPropagation();
    event.dataTransfer.dropEffect=processingProductImages||busy||productImages.length>=6?"none":"copy";
  };
  const productImagesDragLeave=(event:DragEvent<HTMLDivElement>)=>{
    event.preventDefault();event.stopPropagation();
    productImageDragDepth.current=Math.max(0,productImageDragDepth.current-1);
    if(!productImageDragDepth.current)setDraggingProductImages(false);
  };
  const productImagesDrop=(event:DragEvent<HTMLDivElement>)=>{
    event.preventDefault();event.stopPropagation();
    productImageDragDepth.current=0;setDraggingProductImages(false);
    if(!processingProductImages&&!busy)void addProductImages(Array.from(event.dataTransfer.files));
  };
  const openFreshProduct=()=>{
    setCreatedProductName(null);setShowProductCopyDialog(false);setShowForm(true);
    setSavedProductSnapshot(null);setDraft({});setProductImages([]);setPublishToB2B(false);
    setNewProductMarkup(null);setNewProductCustomMarkup("");setNewProductCampaignEnabled(false);setError("");setNotice("");
  };
  const openProductCopyDialog=()=>{
    if(!savedProductSnapshot)return;
    setCopyProductImages(false);setShowProductCopyDialog(true);
  };
  const startCopiedProduct=()=>{
    if(!savedProductSnapshot)return;
    const original=savedProductSnapshot.fields;
    // Dükkan requires unique stock codes and barcodes per store.
    const newSku=(original.sku||"URUN").slice(0,150)+"-K"+globalThis.crypto.randomUUID().slice(0,6).toUpperCase();
    setDraft({...original,sku:newSku,barcode:""});
    setProductImages(copyProductImages?[...savedProductSnapshot.images]:[]);
    setPublishToB2B(copyProductImages&&savedProductSnapshot.publishToB2B);
    setNewProductMarkup(null);setNewProductCustomMarkup("");
    setNewProductCampaignEnabled(Boolean(original.campaignPrice));
    setCreatedProductName(null);setShowProductCopyDialog(false);setShowForm(true);
    setError("");
    setNotice("Bilgiler yeni ürün formuna aktarıldı. Stok kodu yenilendi; yeni barkodu girerek kaydedebilirsiniz.");
  };
  const exportPdf=async(invoice:Entry,print=false)=>{
    if(pdfBusyId)return;
    const viewer=print?window.open("","_blank"):null;
    if(viewer){
      viewer.document.title="Çalışkan Dükkân - Fatura Yazdır";
      viewer.document.body.textContent="Yazdırma belgesi hazırlanıyor...";
    }
    setPdfBusyId(String(invoice.id));setError("");
    try{
      const path=invoice.imported_archive
        ?base+"/invoices/archived/"+encodeURIComponent(String(invoice.id).replace(/^archive-/,""))+"/pdf-data"
        :base+"/invoices/"+encodeURIComponent(String(invoice.id))+"/pdf-data";
      const detail=await api(path);
      if(print)showDukkanInvoicePrint(await renderDukkanInvoicePdf(detail),viewer);
      else await exportDukkanInvoicePdf(detail);
      const kind=String(invoice.kind).startsWith("purchase")?"Alış":"Satış";
      setNotice(kind+" belgesi "+(print?"yazdırılmak üzere açıldı":"PDF olarak indirildi")+": "+invoice.invoice_no);
    }catch(e){
      viewer?.close();
      setError("Belge hazırlanamadı: "+(e as Error).message);
    }finally{setPdfBusyId(null);}
  };
  const invoiceRoute=(invoice:Entry,mode:"view"|"edit"|"copy"|"delete")=>
    "/dukkan/faturalar/"+encodeURIComponent(String(invoice.id))+
    "?storeId="+encodeURIComponent(storeId)+"&mode="+mode+"&from="+section;
  const createStore=async(e:FormEvent)=>{
    e.preventDefault();setBusy(true);
    try{await api("/api/dukkan/stores",{method:"POST",body:JSON.stringify({name:newStoreName})});setNewStoreName("");setShowNewStore(false);await loadStores();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const submitSpecial=async(resource:string,payload:Entry)=>{
    setBusy(true);setError("");
    try{await api(base+"/"+resource,{method:"POST",body:JSON.stringify(payload)});setNotice("İşlem kaydedildi");setDraft({});setRefresh(n=>n+1);}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const issueStaffCode=async(m:Entry)=>{
    if(staffCodeBusy||!window.confirm(String(m.username)+" için 15 dakikalık tek kullanımlık şifre belirleme kodu oluşturulsun mu? Önceki geçici kod iptal edilir."))return;
    setStaffCode(null);setStaffCodeBusy(true);setError("");
    try{const result=await api(base+"/members/"+encodeURIComponent(String(m.user_id))+"/temporary-code",{method:"POST"});setStaffCode({...result,storeId});}
    catch(e){setError((e as Error).message);}finally{setStaffCodeBusy(false);}
  };
  const downloadCariExcel=async(kind:"debt"|"credit")=>{
    if(!storeId||exportingCari)return;
    setExportingCari(kind);
    setError("");
    try{
      const response=await fetch(base+"/report/cari-excel?type="+kind,{
        credentials:"include",cache:"no-store"
      });
      if(!response.ok){
        const body=await response.json().catch(()=>({}));
        throw new Error(body.error||"Cari Excel raporu indirilemedi.");
      }
      const blob=await response.blob();
      const objectUrl=URL.createObjectURL(blob);
      const anchor=document.createElement("a");
      anchor.href=objectUrl;
      anchor.download="caliskan-dukkan-"+(kind==="debt"?"borclu":"alacakli")+"-cariler.xlsx";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(()=>URL.revokeObjectURL(objectUrl),30000);
    }catch(error){
      setError((error as Error).message);
    }finally{
      setExportingCari(null);
    }
  };
  const downloadCariPdf=async()=>{
    if(!storeId||exportingCari)return;
    setExportingCari("combined-pdf");setError("");
    try{
      const response=await fetch(base+"/report/cari-pdf-data",{credentials:"include",cache:"no-store"});
      if(!response.ok){const body=await response.json().catch(()=>({}));throw Error(body.error||"Cari PDF raporu hazırlanamadı.");}
      const report=await response.json();
      const [{renderCariBalanceReport},{registerInvoiceFonts},{loadB2BPrintLogo,isCaliskanGroup}]=await Promise.all([
        import("@shared/dukkan-cari-balance-pdf"),import("@/lib/dukkan-vector-pdf"),import("@/lib/dukkan-b2b-print-logo")
      ]);
      const canvas=isCaliskanGroup(report.storeName)?await loadB2BPrintLogo():null;
      const logo=canvas?{data:canvas.toDataURL("image/png"),width:canvas.width,height:canvas.height}:undefined;
      const pdf=await renderCariBalanceReport(report,registerInvoiceFonts,logo);
      pdf.save("caliskan-dukkan-borclu-ve-alacakli-cariler-"+new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul"}).format(new Date(report.generatedAt))+".pdf");
    }catch(error){setError((error as Error).message);}finally{setExportingCari(null);}
  };
  const updateInstrument=async(row:Entry,status:string)=>{
    setBusy(true);try{await api(base+"/instruments/"+row.id,{method:"PATCH",body:JSON.stringify({status})});setRefresh(n=>n+1);}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const refreshInvoiceProducts=async()=>{const result=await api(base+"/data/products");if(!Array.isArray(result))throw Error("Ürün listesi yenilenemedi.");setProducts(result);};
  const updateLine=(i:number,k:keyof DocLine,v:string)=>setLines(old=>old.map((l,n)=>{
    if(n!==i)return l;
    const next={...l,[k]:v};
    if(k==="productId"){const selected=products.find(p=>String(p.id)===v);next.unitPrice=String(section==="purchases"?selected?.purchase_price||0:selected?.sale_price||0);}
    return next;
  }));
  const applyInvoiceProductSelection=(index:number,ids:string[])=>{
    const selected=[...new Set(ids)].map(id=>products.find(p=>String(p.id)===id));
    if(!selected.length||selected.some(p=>!p))return;
    setLines(old=>{
      if(!old[index]||old.length-1+selected.length>200)return old;
      const replacements=selected.map((item,n)=>{
        const p=item!;
        const productId=String(p.id);
        if(n===0&&old[index].productId===productId)return old[index];
        return {...(n===0?old[index]:NEW_LINE),productId,
          unitPrice:String(section==="purchases"?p.purchase_price||0:p.sale_price||0)};
      });
      return [...old.slice(0,index),...replacements,...old.slice(index+1)];
    });
  };
  const wholePieceQuantity=(l:DocLine)=>{
    const unit=String(products.find(p=>String(p.id)===l.productId)?.unit||"adet").trim().toLocaleUpperCase("tr-TR");
    return unit==="ADET"&&(!l.quantity||Number.isInteger(Number(l.quantity)));
  };
  const stockWarnings=section==="sales"&&(!draft.kind||draft.kind==="sale")?invoiceStockWarnings(lines,products):new Map();
  const invoiceQuantityTotals=lines.reduce<Record<string,number>>((acc,l)=>{
    const p=products.find(p=>String(p.id)===l.productId);
    if(p){const unit=String(p.unit||"adet").toLocaleUpperCase("tr-TR");const q=Number(l.quantity);if(Number.isFinite(q)&&q>0)acc[unit]=(acc[unit]||0)+q;}
    return acc;
  },{});
  const invoiceQuantityLabel=Object.entries(invoiceQuantityTotals).map(([unit,q])=>formatProductQuantity(q)+" "+unit).join(" · ")||"0 ADET";
  const total=lines.reduce((sum,l)=>sum+Number(l.quantity||0)*Number(l.unitPrice||0)*(1+Number(section==="orders"?0:l.taxRate||0)/100),0);
  const isCariSection=section==="parties"||section==="suppliers";
  const invoiceList=["sales","purchases"].includes(section)&&!standaloneInvoiceCreate;
  const searchTerm=invoiceSearch.trim();
  const searchKey=storeId+":"+section+":"+searchTerm;
  const searching=invoiceList&&!!searchTerm;
  const searchError=searching&&invoiceSearchError?.key===searchKey?invoiceSearchError.message:"";
  const searchLoading=searching&&!searchError&&invoiceSearchResult?.key!==searchKey;
  useEffect(()=>{
    if(!searching||!storeId)return;
    let cancelled=false;
    setInvoiceSearchError(null);
    const timer=window.setTimeout(()=>{
      const params=new URLSearchParams({search:searchTerm,invoiceType:section});
      void api(base+"/data/invoices?"+params.toString()).then(result=>{
        if(!cancelled)setInvoiceSearchResult({key:searchKey,rows:Array.isArray(result)?result:[]});
      }).catch(e=>{if(!cancelled)setInvoiceSearchError({key:searchKey,message:(e as Error).message});});
    },250);
    return()=>{cancelled=true;window.clearTimeout(timer);};
  },[searching,storeId,section,searchTerm,searchKey,base,refresh]);
  const b2bOrders=useB2BSalesOrders(storeId,invoiceSearch,refresh,section==="sales"&&invoiceList&&isAdmin&&!embeddedProductCreate);
  const [b2bOrderAction,setB2BOrderAction]=useState<B2BOrderAction|null>(null);
  const listed=(searching?(invoiceSearchResult?.key===searchKey?invoiceSearchResult.rows:[]):rows).filter(v=>{
    if(section==="sales")return ["sale","sale_return"].includes(v.kind);
    if(section==="purchases")return ["purchase","purchase_return"].includes(v.kind);
    if(!isCariSection)return true;
    // Imported legacy "both" records stay on Cari Hesaplar until explicitly reclassified.
    if(section==="suppliers"&&v.type!=="supplier")return false;
    if(section==="parties"&&v.type==="supplier")return false;
    const haystack=[v.name,v.source_cari_no,v.account_code,v.city,v.phone,v.email]
      .filter(Boolean).join(" ").toLocaleLowerCase("tr-TR");
    if(!cariSearch.trim().toLocaleLowerCase("tr-TR").split(/\s+/).filter(Boolean)
      .every(part=>haystack.includes(part)))return false;
    const balance=Number(v.balance||0);
    if(cariFilter==="debtor"&&balance<=0)return false;
    if(cariFilter==="creditor"&&balance>=0)return false;
    return true;
  }).sort((a,b)=>{
    if(!isCariSection)return 0;
    if(cariFilter==="recent"){
      const recentA=a.last_transaction_at?new Date(a.last_transaction_at).getTime():0;
      const recentB=b.last_transaction_at?new Date(b.last_transaction_at).getTime():0;
      if(recentA!==recentB)return recentB-recentA;
    }
    if(cariFilter==="debtor"||cariFilter==="creditor"){
      const difference=Math.abs(Number(b.balance||0))-Math.abs(Number(a.balance||0));
      if(difference)return difference;
    }
    return String(a.name||"").localeCompare(String(b.name||""),"tr-TR");
  });
  const displayed:Entry[]=section==="sales"&&invoiceList&&isAdmin&&!searchLoading?mergeB2BSales(listed,b2bOrders.data||[]):listed;
  const visibleCariIds=displayed.map(row=>String(row.id));
  const selectedCariCount=visibleCariIds.filter(cariId=>selectedCariIds.has(cariId)).length;
  const deleteCariCards=async(cards:Entry[])=>{
    if(!isManager||!canAccount||!cards.length||bulkCariBusy)return;
    const ids=cards.map(row=>String(row.id));
    if(!window.confirm(cards.length===1
      ?String(cards[0].name)+" (Cari No: "+String(cards[0].source_cari_no||cards[0].id)+") kartı kalıcı olarak silinsin mi? Bağlı hareket veya belge varsa silinmez."
      :cards.length+" seçili cari kart kalıcı olarak silinsin mi? Herhangi bir kartın hareketi veya belgesi varsa hiçbir kart silinmez."))return;
    if(window.prompt("Cari kartları silmeyi onaylamak için SİL yazın:")!=="SİL")return;
    setBulkCariBusy(true);setError("");setNotice("");
    try{
      const result=await api(base+"/parties/bulk-delete",{method:"POST",body:JSON.stringify({partyIds:ids.map(Number),confirmation:"SİL"})});
      const deleted=new Set<string>((result.deletedIds||[]).map(String));
      setRows(previous=>previous.filter(row=>!deleted.has(String(row.id))));
      setSelectedCariIds(previous=>new Set([...previous].filter(id=>!deleted.has(id))));
      setNotice(result.partyCount+" cari kart silindi.");
      setRefresh(previous=>previous+1);
    }catch(error){setError((error as Error).message);}
    finally{setBulkCariBusy(false);}
  };
  const clearSelectedCariMovements=async()=>{
    const partyIds=visibleCariIds.filter(cariId=>selectedCariIds.has(cariId)).map(Number);
    if(!partyIds.length||bulkCariBusy)return;
    if(!window.confirm(partyIds.length+" carinin bütün cari hareketleri kalıcı olarak silinecek. Cari kartları ve faturalar korunacak. Devam edilsin mi?"))return;
    const confirmation=window.prompt("Bu işlemin geri dönüşü yoktur. Onaylamak için TEMİZLE yazın:");
    if(confirmation!=="TEMİZLE")return;
    setBulkCariBusy(true);setError("");
    try{
      const result=await api(base+"/parties/bulk-clear-movements",{
        method:"POST",body:JSON.stringify({partyIds,confirmation})
      });
      setSelectedCariIds(new Set());
      setNotice(result.partyCount+" carinin "+result.deletedMovements+" hareketi temizlendi; bakiyeler sıfırlandı.");
      setRefresh(previous=>previous+1);
    }catch(error){setError((error as Error).message);}
    finally{setBulkCariBusy(false);}
  };
  const categoryRows=useMemo(()=>rows.filter(row=>row._source==="dukkan"&&String(row.store_id)===storeId),[rows,storeId]);
  const matchingProducts=useMemo(()=>selectDukkanProducts(selectedCategory?categoryRows.filter(row=>categoryKey(row.category)===selectedCategory.key):rows,productToolbar),[rows,categoryRows,selectedCategory,productToolbar]);
  const pagedProducts=useMemo(()=>paginateDukkanProducts(matchingProducts,productToolbar.page,productToolbar.pageSize),[matchingProducts,productToolbar.page,productToolbar.pageSize]);
  const tableRows=section==="products"?pagedProducts.rows:displayed;
  const typeLabel:Record<string,string>={sale:"Satış",purchase:"Alış",sale_return:"Satış İadesi",purchase_return:"Alış İadesi",received:"Alınan",issued:"Verilen",pending:"Bekliyor",settled:"Tahsil/Ödendi",bounced:"Karşılıksız",cancelled:"İptal"};

  return (
    <div data-dukkan-scroll={embeddedProductCreate?"product-create":"main"} className={embeddedProductCreate?"bg-[#f3f7fc] text-[#172945]":"h-full min-h-0 min-w-0 overflow-y-auto overscroll-y-contain bg-[#f3f7fc] text-[#172945]"}>
      <div className={embeddedProductCreate?"p-2 sm:p-3":"mx-auto max-w-[1700px] px-3 pt-3 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:px-7 md:pt-7"}>
        {!embeddedProductCreate&&<DukkanWorkspaceHeader logo={branding?.dukkan_logo} stores={stores.map(item=>({id:Number(item.id),name:String(item.name||"Mağaza")}))} storeId={storeId} onStoreChange={next=>{if(embeddedProductCreate)return;goModule(section,next);}}
          onRefresh={()=>setRefresh(n=>n+1)} isAdmin={isAdmin} isSuperAdmin={isSuperAdmin} onNewStore={()=>setShowNewStore(v=>!v)}/>}
        {error&&<div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {notice&&<div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}
        {showNewStore&&<form onSubmit={createStore} className={softCard+" mb-4 flex flex-wrap gap-2"}><input className={inputClass+" flex-1"} placeholder="Yeni mağaza adı" required value={newStoreName} onChange={e=>setNewStoreName(e.target.value)}/><button className={buttonClass} disabled={busy}>Oluştur</button></form>}
        {!storeId?<div className={softCard+" text-center"}><Building2 className="mx-auto mb-3 text-slate-400" size={34}/><h2 className="font-bold">Henüz erişilebilir mağaza yok</h2><p className="mt-2 text-sm text-slate-500">Çalışkan Admin yöneticisi mağaza oluşturup kullanıcıları mağazaya atayabilir.</p>{embeddedProductCreate&&<button type="button" onClick={embeddedProductCreate.onCancel} className="mt-4 rounded-xl border bg-white px-4 py-2 text-sm font-bold">Ürün Seçimine Dön</button>}</div>:<>
          <WorkspaceLayout selected={section}
            showCategories={section==="products"&&showCategories}
            onCategories={embeddedProductCreate?undefined:()=>{setSelectedProductIds(new Set());goModule("products",storeId,null,true);}}
            onSelect={next=>goModule(next)}
            cashier={cashier} showSettings={canAccessSettings} {...(embeddedProductCreate?{}:{showOfficial:isAdmin&&canReviseInvoice})}>
          {section==="overview"&&!embeddedProductCreate&&<section className="mb-4 min-w-0 md:hidden" aria-label="Mobil Dükkan genel bakış">
             <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
              <h2 className="flex min-w-0 items-center gap-2 text-lg font-black tracking-tight text-[#122b4f]"><LayoutDashboard size={21} className="shrink-0"/> Genel Bakış</h2>
              {canAccount&&<span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#dce5f1] bg-white px-2.5 py-2 text-[10px] font-semibold text-slate-600"><CalendarDays size={13}/> Tüm dönemler</span>}
             </div>
             {canAccount&&<div className="mb-4 grid grid-cols-2 gap-2">
              {([
               {title:"Net Satış",value:report?.sales,icon:ReceiptText,money:true},
               {title:"Net Alış",value:report?.purchases,icon:ShoppingCart,money:true},
               {title:"Ürün Çeşidi",value:report?.stock?.product_count,icon:Package,money:false},
               {title:"Cari Net Bakiye",value:report?.netBalance,icon:Wallet,money:true}
              ] as const).map(metric=><div key={metric.title} className="flex min-w-0 items-center gap-2 rounded-xl border border-[#e2eaf5] bg-white p-2.5 shadow-sm">
               <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#e9f3ff] text-[#145595]"><metric.icon size={19}/></span>
               <div className="min-w-0 flex-1"><h3 className="text-[11px] font-semibold leading-tight text-[#183b5e]">{metric.title}</h3><p className="mt-1 break-words text-sm font-black tabular-nums leading-tight text-[#122b4f]">{reportStoreId===storeId&&metric.value!=null&&Number.isFinite(Number(metric.value))?(metric.money?currency(metric.value):fmt(metric.value)):"—"}</p></div>
              </div>)}
             </div>}
             <h2 className="mb-2 flex items-center gap-2 text-base font-black text-[#122b4f]"><Zap size={19}/> Hızlı İşlemler</h2>
             <div className="mb-4 grid grid-cols-2 gap-2">
              {([
               {title:"Yeni Satış",icon:ReceiptText,key:"sales"},
               {title:"Ürün Yönetimi",icon:Package,key:"products"},
               {title:"Satın Alma",icon:ShoppingCart,key:"purchases"},
               {title:"Cari Hesaplar",icon:Users,key:"parties"}
              ] as const).filter(action=>!cashier||["sales","parties"].includes(action.key)).map(action=><button type="button" key={action.key} disabled={action.key==="sales"&&(!isWriter||busy)} onClick={()=>action.key==="sales"?openNewInvoice("sale"):goModule(action.key)} className="flex min-h-[54px] min-w-0 items-center gap-2 rounded-xl border border-[#e2eaf5] bg-white p-2.5 text-left shadow-sm disabled:opacity-50">
               <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#e9f3ff] text-[#145595]"><action.icon size={18}/></span>
               <strong className="min-w-0 flex-1 text-xs font-bold leading-tight text-[#102a4a]">{action.title}</strong><ChevronRight size={14} className="shrink-0 text-slate-400"/>
              </button>)}
             </div>
             <div className="overflow-hidden rounded-xl border border-[#e2eaf5] bg-white px-2 shadow-sm">
              {([
               {title:"Satış Siparişleri",icon:ReceiptText,key:"sales"},
               ...(isAdmin&&canReviseInvoice?[{title:"Satış Faturaları",icon:FileText,key:"official-sales" as const}]:[]),
               ...(!cashier?[{title:"Stok Hareketleri",icon:Boxes,key:"stock" as const},{title:"Raporlar",icon:BarChart3,key:"reports" as const}]:[])
              ] as const).map((item,index)=><button type="button" onClick={()=>goModule(item.key)} key={item.key} className={"flex min-h-[47px] w-full items-center gap-2 px-1 py-1.5 text-left "+(index?"border-t border-[#e6edf6]":"")}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#e9f3ff] text-[#145595]"><item.icon size={17}/></span><span className="min-w-0 flex-1 text-xs font-bold text-[#102a4a]">{item.title}</span><ChevronRight size={16} className="text-slate-400"/></button>)}
             </div>
             {canAccount&&<details className="mt-3 rounded-xl border border-[#e2eaf5] bg-white px-3 py-2 text-xs text-slate-600"><summary className="cursor-pointer font-semibold">Diğer finansal göstergeler</summary><div className="mt-2 grid grid-cols-2 gap-2"><div><p>Stok Maliyeti</p><strong className="block break-words text-sm text-[#122b4f]">{reportStoreId===storeId&&report?.stock?.stock_cost!=null?currency(report.stock.stock_cost):"—"}</strong></div><div><p>Banka Bakiyesi</p><strong className="block break-words text-sm text-[#122b4f]">{reportStoreId===storeId&&report?.bankBalance!=null?currency(report.bankBalance):"—"}</strong></div></div></details>}
           </section>}
           {section==="overview"&&<div className="mb-5 hidden grid-cols-2 gap-3 md:grid xl:grid-cols-4">
             {([{title:"Yeni Satış",subtitle:"Hızlı fatura oluştur",icon:ReceiptText,key:"sales"},{title:"Ürün Yönetimi",subtitle:"Stok kartlarına eriş",icon:Package,key:"products"},
               {title:"Cari Hesaplar",subtitle:"Tahsilat ve alacaklar",icon:Users,key:"parties"},{title:"Rapor Merkezi",subtitle:"İşletme performansı",icon:BarChart3,key:"reports"}] as const)
              .filter(item=>!cashier||["sales","parties"].includes(item.key)).map(action=><button key={action.key} onClick={()=>action.key==="sales"?openNewInvoice("sale"):goModule(action.key)}
               className="group flex items-center gap-3 rounded-[22px] border border-[#e2eaf5] bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-md">
               <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#e9f3ff] text-[#145595]"><action.icon size={20}/></span>
               <span className="min-w-0 flex-1"><strong className="block text-sm font-bold text-[#102a4a]">{action.title}</strong><span className="mt-0.5 block text-[11px] text-slate-500">{action.subtitle}</span></span>
               <ArrowUpRight size={16} className="text-slate-300 group-hover:text-sky-600"/>
              </button>)}
           </div>}
          {section==="reports"&&canAccount&&<DukkanDailyReports key={storeId} base={base} storeName={String(currentStore?.name||"")} refresh={refresh}/>}
      {section==="reports"&&canAccount&&<DukkanShippingExpenses key={storeId+"-shipping"} base={base} refresh={refresh}/>}
          {section==="reports"&&canAccount&&<h2 className="mb-3 text-sm font-bold text-slate-600">Genel durum · Tüm dönemler / Güncel bakiyeler</h2>}
          {canAccount&&(section==="overview"||section==="reports")&&<div className={"mb-5 grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6 "+(section==="overview"?"hidden md:grid":"grid")}>
            {[
              ["Net Satış",currency(report?.sales)],["Net Alış",currency(report?.purchases)],
              ["Stok Maliyeti",currency(report?.stock?.stock_cost)],["Ürün Çeşidi",fmt(report?.stock?.product_count)],
              ["Cari Net Bakiye",currency(report?.netBalance)],["Banka Bakiyesi",currency(report?.bankBalance)]
            ].map(([title,value],index)=><div key={title} className="relative overflow-hidden rounded-[22px] border border-[#e2eaf5] bg-white px-4 py-5 shadow-sm transition hover:shadow-md">
                <div className={"absolute left-0 top-0 h-full w-1 "+(index===0?"bg-sky-500":index===1?"bg-indigo-500":index===2?"bg-emerald-500":"bg-[#bbcdf2]")}/>
                <div className="flex items-center justify-between gap-1"><p className="text-[11px] font-semibold text-slate-500">{title}</p><span className="h-2 w-2 rounded-full bg-[#d3e6fb]"/></div>
                <p className="mt-3 truncate text-xl font-black tabular-nums tracking-tight text-[#142b4e]">{value}</p>
               </div>)}
          </div>}
          {!embeddedProductCreate&&section==="overview"&&["owner","manager","accountant"].includes(String(currentStore?.role))&&<DukkanTodayActivity key={storeId} base={base} refresh={refresh}/>}
          {section==="reports"&&canAccount&&<section className={softCard+" mb-4"} aria-label="Cari hesap bakiye raporları">
            <h2 className="text-lg font-extrabold text-[#142b4e]">Cari Hesap Bakiye Raporları</h2>
            <p className="mb-4 mt-1 text-sm text-slate-500">Güncel hareketlerden hesaplanan borçlu ve alacaklı carileri ayrı Excel (.xlsx) veya birleşik PDF olarak indirin. Sıfır bakiyeliler dahil edilmez.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["debt","credit"] as const).map(kind=>{
                const matched=parties.filter(p=>kind==="debt"?Number(p.balance)>0:Number(p.balance)<0);
                const cents=matched.reduce((sum,p)=>sum+Math.round(Math.abs(Number(p.balance))*100),0);
                return <div key={kind} className="rounded-2xl border border-[#e0e9f5] bg-[#f8fbff] p-4">
                  <h3 className="font-bold text-[#163251]">{kind==="debt"?"Borçlu Cariler":"Alacaklı Cariler"}</h3>
                  <p className="mt-1 text-sm text-slate-500">{matched.length} cari hesap</p>
                  <p className="my-3 text-lg font-black tabular-nums text-[#142b4e]">{currency(cents/100)}</p>
                  <button type="button" disabled={exportingCari!==null}
                    onClick={()=>{void downloadCariExcel(kind);}} className={buttonClass+" w-full"}>
                    <Download size={17}/>
                    {exportingCari===kind?"Excel hazırlanıyor...":"Excel İndir (.xlsx)"}
                  </button>
                </div>;
              })}
            </div>
            <div className="mt-3 rounded-2xl border border-[#d6e5f5] bg-[#f8fbff] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3"><span className="rounded-xl border border-[#d6e5f5] bg-white p-3 text-[#143e6d]"><FileText size={23}/></span><div>
                  <h3 className="font-bold text-[#163251]">Borçlu ve Alacaklı Cariler</h3>
                  <p className="mt-1 text-sm text-slate-500">Tek sayfa PDF · Borçlular, alacaklılar ve net bakiye özeti · A4 dikey</p>
                  <p className="mt-2 text-sm font-bold tabular-nums text-[#142b4e]">{parties.filter(p=>Number(p.balance)!==0).length} cari hesap · Net bakiye: {currency(parties.reduce((sum,p)=>sum+Math.round(Number(p.balance||0)*100),0)/100)}</p>
                </div></div>
                <button type="button" disabled={exportingCari!==null} onClick={()=>void downloadCariPdf()} className={buttonClass+" w-full sm:w-auto"}>
                  {exportingCari==="combined-pdf"?<Loader2 size={17} className="animate-spin"/>:<Download size={17}/>}
                  {exportingCari==="combined-pdf"?"PDF hazırlanıyor...":"PDF İndir"}
                </button>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-500">Excel sütunları: Cari No, Hesap Kodu, Cari Adı, İl, Telefon, Cari Tipi, Vergi No, E-posta, Özel Kod ve Bakiye (TL).</p>
          </section>}
          {section==="reports"&&<div className={softCard+" mb-4"}><h2 className="font-bold">Vadesi geçmiş çek ve senetler</h2><p className="mt-2 text-sm">Belge: {fmt(report?.overdue?.count)} · Toplam: {currency(report?.overdue?.amount)}</p><p className="mt-2 text-xs text-slate-500">Raporlar kayıtlı işlemlerden üretilir; resmî mali tablo veya GİB e-Fatura yerine geçmez.</p></div>}
          {section==="settings"&&<div className={softCard+" mb-5"}>
            <div className="mb-4">
              <h2 className="text-lg font-black text-[#173758]">Ayarlar</h2>
              <p className="mt-1 text-xs text-slate-500">Mağaza yönetimi ve yazdırılabilir belge şablonları</p>
            </div>
            <nav aria-label="Ayarlar bölümleri" className="flex flex-wrap gap-2">
              <button type="button" onClick={()=>setSettingsView("general")} aria-pressed={settingsView==="general"}
                className={"inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition "+
                  (settingsView==="general"?"bg-[#123d70] text-white":"border border-[#d8e5f3] bg-white text-[#365a7f] hover:bg-sky-50")}>
                <Building2 size={17}/> Genel Ayarlar
              </button>
              {(canManage||isSuperAdmin)&&<button type="button" onClick={()=>setSettingsView("forms")} aria-pressed={settingsView==="forms"}
                className={"inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition "+
                  (settingsView==="forms"?"bg-[#123d70] text-white":"border border-[#d8e5f3] bg-white text-[#365a7f] hover:bg-sky-50")}>
                <FileText size={17}/> Formlar
              </button>}
            {canManage&&<button type="button" onClick={()=>setSettingsView("mail")} aria-pressed={settingsView==="mail"} className={"inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition "+(settingsView==="mail"?"bg-[#123d70] text-white":"border border-[#d8e5f3] bg-white text-[#365a7f] hover:bg-sky-50")}><Mail size={17}/> Mail</button>}
            </nav>
          </div>}
          {section==="settings"&&settingsView==="forms"&&(canManage||isSuperAdmin)&&<DukkanInvoiceFormSettings
            key={storeId} base={base} storeId={storeId}
            storeName={String(currentStore?.name||"Çalışkan Dükkân")}
            canEdit={canManage}/>}
          {section==="settings"&&settingsView==="mail"&&canManage&&<DukkanMailSettings key={storeId} base={base}/>}
          {section==="settings"&&settingsView==="general"&&<DukkanTextSizeSettings/>}
          {section==="settings"&&settingsView==="general"&&<DukkanDesktopDownload/>}
          {section==="settings"&&settingsView==="general"&&canManage&&<div className={softCard+" mb-5"}><h2 className="mb-3 font-bold">Personel ve Mağaza Yetkileri</h2><form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void submitSpecial("members",{username:draft.memberUsername,role:draft.memberRole||"cashier"});}}><input className={inputClass+" flex-1"} value={draft.memberUsername||""} onChange={e=>put("memberUsername",e.target.value)} required placeholder="Sistemde kayıtlı kullanıcı adı / e-posta"/><select className={inputClass} value={draft.memberRole||"cashier"} onChange={e=>put("memberRole",e.target.value)}><option value="cashier">Kasiyer</option><option value="accountant">Muhasebeci</option><option value="manager">Mağaza Müdürü</option><option value="viewer">Yalnızca Görüntüleme</option></select><button className={buttonClass} disabled={busy}>Yetki Ata</button></form><div className="mt-3 space-y-2">{members.map(m=><div key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"><span>{m.username} · {m.role}</span>{currentStore?.role==="owner"&&isAdmin&&m.role!=="owner"&&<button type="button" disabled={staffCodeBusy} onClick={()=>void issueStaffCode(m)} className="rounded-lg border border-sky-200 bg-white px-3 py-2 font-semibold text-sky-800 disabled:opacity-40"><Lock size={13} className="mr-1 inline"/>Geçici Kod Oluştur</button>}</div>)}</div>{staffCode&&staffCode.storeId===storeId&&<div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><p className="font-semibold">{staffCode.username} · Tek kullanımlık kod</p><code className="my-2 block select-all break-all font-mono">{staffCode.code}</code><p className="text-xs">15 dakika geçerlidir. Kodu yalnızca ilgili personele iletin; şifre alanına girerek yeni şifresini belirlesin.</p><div className="mt-2 flex gap-2"><button type="button" className="rounded-lg bg-white px-3 py-2 font-semibold" onClick={()=>void navigator.clipboard.writeText(staffCode.code).then(()=>setNotice("Kod kopyalandı")).catch(()=>setError("Kod kopyalanamadı; elle seçip kopyalayın."))}>Kopyala</button><button type="button" className="rounded-lg bg-white px-3 py-2" onClick={()=>setStaffCode(null)}>Kapat</button></div></div>}</div>}
          {section==="settings"&&settingsView==="general"&&isSuperAdmin&&<DukkanSuperManagerPanel storeId={storeId}
            onCreated={name=>{setNotice(name+" süper yönetici olarak oluşturuldu. Çalışkan Admin ve Dükkan hesap bilgileriyle giriş hazır.");setRefresh(v=>v+1);}}
            onError={setError}/>}
          {section==="settings"&&settingsView==="general"&&(canManage||isSuperAdmin)&&<div className="mb-5">
            <div className={softCard}>
              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-[#e6f2ff] p-3 text-[#124b85]"><Building2 size={22}/></div>
                <div><h2 className="text-lg font-black text-[#132b50]">Mağaza Ayarları</h2>
                  <p className="mt-1 text-xs text-slate-500">{currentStore?.name} · Kullanıcı ve yetki yönetimi</p></div>
              </div>
              <p className="mt-4 text-xs leading-6 text-slate-600">Personel yetkileri yalnızca seçili mağaza için geçerlidir. Süper yönetici ise tüm Çalışkan Admin modüllerine erişebilen yüksek yetkili bir hesaptır.</p>
            </div>
          </div>}
          {section==="orders"&&isAdmin&&currentStore&&<div className={softCard+" mb-5"}><AdminOrders storeId={storeId} onInvoiceCreated={()=>{setRefresh(v=>v+1);goModule("sales");}}/></div>}
          {section==="official-sales"||section==="official-purchases"||section==="official-stock"?(isAdmin&&canReviseInvoice?<EdmWorkspace key={section} view={section==="official-sales"?"sales":section==="official-purchases"?"purchases":"stock"}/>:<div role="alert" className={softCard}>Resmi belgelere erişim için yönetici ve muhasebe yetkisi gerekir.</div>):section==="cargo"?<DukkanPttCargo key={storeId} base={base} canManage={canManage} canWrite={isWriter} isAdmin={isAdmin}/>:section==="logistics"||section==="freight"?<DukkanFreightDirectory key={storeId} base={base} canManage={canManage}/>:section==="sales-drafts"||section==="purchase-drafts"?(section==="purchase-drafts"&&(!currentStore||!canAccount)?<div className={softCard} role="alert">Alış taslaklarını görüntüleme yetkiniz yok.</div>:<DukkanSalesDrafts key={storeId+":"+section} kind={section==="purchase-drafts"?"purchase":"sale"} storeId={storeId} canWrite={isWriter} canManageProducts={canManage} refresh={refresh} onNew={()=>openNewInvoice(section==="purchase-drafts"?"purchase":"sale")} onPosted={()=>{setRefresh(v=>v+1);goModule(section==="purchase-drafts"?"purchases":"sales");}}/>):section==="products"&&showCategories&&!standaloneProductCreate?<DukkanProductCategories key={storeId} canPublishWeb={isAdmin} rows={categoryRows} loading={categoryDataStore!==storeId} onAll={()=>{goModule("products");setProductToolbar({...DEFAULT_PRODUCT_TOOLBAR});}} onSelect={(key,name)=>{goModule("products",storeId,{key,name});setSelectedProductIds(new Set());setProductToolbar({...DEFAULT_PRODUCT_TOOLBAR});}}/>:section!=="settings"&&section!=="reports"&&<div className={softCard}>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#277ab5]">YÖNETİM MODÜLÜ</span>
                <h2 className="mt-1 text-xl font-black tracking-tight text-[#122b4f]">
                  {standaloneProductCreate&&section==="products"?"Yeni Ürün Ekle":standaloneSalesCreate&&section==="sales"?"Yeni Satış Faturası":standalonePurchaseCreate&&section==="purchases"?"Yeni Alış Faturası":section==="orders"?"Mağaza Siparişleri":SECTIONS.find(t=>t.key===section)?.label}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {standaloneProductCreate&&section==="products"?"Yeni ürün kaydı · "+String(currentStore?.name||"Mağaza"):
                    standaloneInvoiceCreate?"Fatura oluşturma · "+String(currentStore?.name||"Mağaza"):
                    (section==="stock"?products.length:displayed.length)+" kayıt · "+currentStore?.name}
                </p>
              </div>
              {embeddedProductCreate&&<button type="button" onClick={embeddedProductCreate.onCancel} disabled={busy||processingProductImages} className="rounded-xl border bg-white px-4 py-2 text-sm font-bold disabled:opacity-50">Ürün Seçimine Dön</button>}
              {!embeddedProductCreate&&standaloneProductCreate&&section==="products"&&<a
                href={"/dukkan?tab=products&storeId="+encodeURIComponent(storeId)} onClick={e=>{e.preventDefault();backOr(()=>navigate(moduleUrl("products")));}}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-[#183c6c] transition hover:bg-slate-50">
                Ürün Listesine Dön
              </a>}
              {standaloneInvoiceCreate&&["sales","purchases"].includes(section)&&<button type="button" disabled={busy} onClick={()=>{if(!showForm||window.confirm("Kaydedilmemiş fatura bilgileri silinsin mi?"))goModule(section);}} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-[#183c6c] transition hover:bg-slate-50">{section==="sales"?"Satış":"Alış"} Faturalarına Dön</button>}
               {!standaloneInvoiceCreate&&section==="sales"&&isWriter&&<button type="button" disabled={busy} onClick={()=>openNewInvoice("sale")} className={buttonClass} aria-label="Yeni satış faturası oluştur"><Plus size={15}/> Yeni Satış Faturası</button>}
               {!standaloneInvoiceCreate&&section==="purchases"&&canAccount&&<div className="flex flex-wrap gap-2"><button type="button" className={buttonClass} onClick={()=>goModule("purchase-drafts")}><FileText size={15}/> Taslak Alış Faturaları</button>{isWriter&&<button type="button" disabled={busy} className={buttonClass} onClick={()=>{if(showForm){setShowForm(false);setDraft({});setLines([{...NEW_LINE}]);}else openNewInvoice("purchase");}}><Plus size={15}/> {showForm?"Formu Kapat":"Yeni Alış Faturası"}</button>}</div>}
               {section==="products"&&isWriter&&canManage&&!standaloneProductCreate&&
                <button type="button" className={buttonClass} onClick={()=>
                  navigate("/dukkan/urunler/yeni?storeId="+encodeURIComponent(storeId))}>
                  <Plus size={15}/> Yeni Ürün Ekle
                </button>}
              {isWriter&&(!cashier||["sales","orders"].includes(section))&&!["products","overview","reports","stock","sales","purchases"].includes(section)&&<button onClick={()=>{
                if(isCariSection){
                  const route="/dukkan?tab="+section+"&storeId="+encodeURIComponent(storeId);
                  const scroll=document.querySelector<HTMLElement>("[data-dukkan-scroll]")?.scrollTop||0;
                  try{
                    sessionStorage.setItem("dukkan:last-cari-list",JSON.stringify({
                      storeId,section,search:cariSearch,filter:cariFilter,scroll,route,
                    }));
                    sessionStorage.setItem("dukkan:return-to-cari","1");
                  }catch{/* deep link still works */}
                  window.history.replaceState(window.history.state,"",route);
                  navigate("/dukkan/cariler/new?storeId="+encodeURIComponent(storeId)+"&from="+section);
                  return;
                }
                setShowForm(v=>!v);setEditingProductId(null);setEditingCatalogId(null);setEditingPartyId(null);setDraft(section==="purchases"&&!showForm?purchaseInvoiceNow():{});
                setEditingInvoiceId(null);setEditingInvoiceRevision(null);setInvoiceCopySource(null);setLines([{...NEW_LINE}]);
                setProductImages([]);setPublishToB2B(false);
              }} className={buttonClass}><Plus size={15} className="mr-1 inline"/>{isCariSection?"Yeni Cari":showForm?"Formu Kapat":"Yeni İşlem"}</button>}
            </div>
            {!standaloneInvoiceCreate&&isWriter&&(["products","instruments","parties","sales","purchases"] as string[]).includes(section)&&(!cashier||["parties","sales"].includes(section))&&(!["products","stock"].includes(section)||canManage)&&
               <div className="mb-4"><DukkanAiDocumentImport key={storeId+section} section={section as AiDocumentDraft["section"]} base={base}
                 parties={parties} products={products} onApply={applyAiDocument} onBalanceSynced={count=>{setNotice(count+" cari hesabın bakiyesi eşitlendi. Düzeltme hareketleri kaydedildi.");setRefresh(v=>v+1);}} onImported={saved=>{if(embeddedProductCreate){embeddedProductCreate.onCreated("");return;}setNotice(saved?(saved.alreadyImported?"Belge daha önce kaydedilmiş. Tekrar işlenmedi. Fatura: ":"Satış fişi seçilen cariye işlendi. Fatura: ")+saved.invoiceNumber:isCariSection?"Cari hareketleri ve fatura kalemleri içe aktarıldı.":"Belgedeki ürünler kaydedildi.");setRefresh(v=>v+1);}}/></div>}
             {standaloneInvoiceCreate&&["sales","purchases"].includes(section)&&!showForm&&createdInvoiceNumber&&<div role="status"
               className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-7">
               <div className="flex items-center gap-3 text-emerald-800">
                 <CheckCircle2 size={27}/>
                 <h3 className="text-lg font-extrabold">{section==="sales"?"Satış":"Alış"} faturası kaydedildi</h3>
               </div>
               <p className="mt-3 text-sm text-emerald-800">Fatura No: <strong>{createdInvoiceNumber}</strong> · Fatura kayıtlarınız merkezi veritabanına işlendi.</p>
               <div className="mt-5 flex flex-wrap gap-3">
                 <button type="button" onClick={()=>{setCreatedInvoiceNumber(null);setShowForm(true);setDraft(newInvoiceFields());setLines([{...NEW_LINE}]);}}
                   className={buttonClass+" inline-flex items-center gap-2"}><Plus size={16}/> Başka Fatura Oluştur</button>
                 <button type="button" onClick={()=>goModule(section)} className="inline-flex items-center rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-bold text-emerald-900 hover:bg-emerald-100">{section==="sales"?"Satış":"Alış"} Faturalarına Dön</button>
               </div>
             </div>}
             {standaloneProductCreate&&section==="products"&&!showForm&&createdProductName&&<div role="status"
               className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-7">
               <div className="flex items-center gap-3 text-emerald-800">
                 <CheckCircle2 size={27}/>
                 <h3 className="text-lg font-extrabold">Ürün başarıyla kaydedildi</h3>
               </div>
               <p className="mt-3 text-sm text-emerald-800"><strong>{createdProductName}</strong> merkezi ürün kayıtlarına eklendi.</p>
               <div className="mt-5 flex flex-wrap gap-3">
                 <button type="button" onClick={openFreshProduct}
                   className={buttonClass}><Plus size={16}/> Yeni Ürün Ekle</button>
                 <button type="button" onClick={openProductCopyDialog} disabled={!savedProductSnapshot}
                   className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-white px-4 py-3 text-sm font-bold text-[#145595] hover:bg-sky-50 disabled:opacity-40">
                   <Copy size={16}/> Ürünü Kopyala</button>
                 <a href={"/dukkan?tab=products&storeId="+encodeURIComponent(storeId)}
                   className="inline-flex items-center rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-bold text-emerald-900 hover:bg-emerald-100">Ürün Listesine Dön</a>
               </div>
             </div>}
             {standaloneProductCreate&&showProductCopyDialog&&savedProductSnapshot&&
               <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4"
                 onMouseDown={event=>{if(event.currentTarget===event.target)setShowProductCopyDialog(false);}}>
                 <section role="dialog" aria-modal="true" aria-labelledby="dukkan-copy-product-title"
                   className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6">
                   <div className="mb-2 flex items-center justify-between gap-3">
                     <h3 id="dukkan-copy-product-title" className="flex items-center gap-2 text-lg font-black text-[#122b4f]">
                       <Copy size={20}/> Ürünü Kopyala
                     </h3>
                     <button type="button" onClick={()=>setShowProductCopyDialog(false)}
                       className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Pencereyi kapat"><X size={19}/></button>
                   </div>
                   <p className="mb-5 text-sm text-slate-600">
                     <strong>{createdProductName||savedProductSnapshot.fields.name}</strong> ürününün bilgileri
                     yeni bir ürün formuna aktarılacak. Kaydetmeden önce düzenleyebilirsiniz.
                   </p>
                   <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#d8e5f4] bg-slate-50 p-4">
                     <input type="checkbox" checked={copyProductImages} disabled={!savedProductSnapshot.images.length}
                       onChange={event=>setCopyProductImages(event.target.checked)}
                       className="mt-1 h-4 w-4 accent-[#145595]"/>
                     <span>
                       <span className="block text-sm font-bold text-[#12345d]">Ürün görsellerini de kopyala</span>
                       <span className="mt-1 block text-xs leading-5 text-slate-600">
                         Varsayılan olarak kapalıdır. {savedProductSnapshot.images.length} görseli de aktarmak için işaretleyin.
                       </span>
                     </span>
                   </label>
                   <p className="mt-3 text-xs leading-5 text-slate-500">
                     Stok kodu benzersizleştirilir, barkod boş bırakılır. Diğer bilgiler korunur.
                     Görseller aktarılmazsa B2B yayını kapalı başlar.
                   </p>
                   <div className="mt-6 flex justify-end gap-2">
                     <button type="button" onClick={()=>setShowProductCopyDialog(false)}
                       className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Vazgeç</button>
                     <button type="button" onClick={startCopiedProduct} className={buttonClass}>
                       <Copy size={16}/> Kopyala ve Düzenle</button>
                   </div>
                 </section>
               </div>}
             {standaloneProductCreate&&section==="products"&&!canManage&&
               <div role="alert" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                 Ürün eklemek için mağaza yöneticisi yetkisi gerekir.
               </div>}
             {section==="sales"&&standaloneSalesCreate&&b2bInvoiceOrderId&&currentStore&&isAdmin&&canReviseInvoice&&<DukkanB2BInvoiceCreate key={storeId+":"+b2bInvoiceOrderId} storeId={storeId} orderId={b2bInvoiceOrderId} onCreated={invoiceId=>{setRefresh(v=>v+1);navigate("/dukkan/faturalar/"+encodeURIComponent(invoiceId)+"?storeId="+encodeURIComponent(storeId)+"&mode=view&from=sales");}}/>}
             {section==="sales"&&b2bInvoiceOrderId&&currentStore&&(!isAdmin||!canReviseInvoice)&&<p role="alert" className="rounded-xl border bg-amber-50 p-3 text-sm text-amber-800">B2B sipariş faturası için yönetici ve muhasebe yetkisi gerekir.</p>}
             {!b2bInvoiceOrderId&&section!=="stock"&&!isCariSection&&showForm&&fields.length>0&&
               (section!=="products"||(isWriter&&canManage))&&(!["sales","purchases"].includes(section)||(isWriter&&(section==="sales"||canAccount)))&&<form id={embeddedProductCreate?"dukkan-inline-product-editor":"dukkan-product-editor"} onSubmit={onSubmit} className="mb-5 scroll-mt-8 rounded-[22px] border border-[#cae3fb] bg-gradient-to-br from-[#f2f8ff] via-white to-white p-5">
              <h3 className="mb-4 text-base font-black text-[#122b4f]">
                {editingCatalogId?"B2B ürün bilgilerini düzenle":editingProductId?"Ürün bilgilerini düzenle":editingPartyId?"Cari hesap bilgilerini düzenle":editingInvoiceId?"Satış faturasını düzenle":invoiceCopySource?"Fatura kopyası oluştur · "+invoiceCopySource:"Yeni kayıt oluştur"}
              </h3>
              <div className={productPriceBox?"grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:grid-rows-[auto_1fr]":""}>
              <div className={"grid grid-cols-1 gap-3 sm:grid-cols-2 "+(productPriceBox?"":"lg:grid-cols-3")}>
                {fields.filter(f=>!productPriceBox||!["purchasePrice","salePrice"].includes(f.key)).map(f=><div key={f.key} className="min-w-0">
                  {["sales","purchases"].includes(section)&&f.key==="partyId"?<><span className="mb-1 block text-xs font-semibold">{f.label}</span><DukkanInvoicePicker kind="party" items={parties} value={draft.partyId||""} onChange={v=>put("partyId",v)} disabled={busy}/></>:<label className="block min-w-0"><span className="mb-1 block text-xs font-semibold">{f.label}</span>
                  {f.type==="select"?<select className={inputClass} required={f.required} disabled={section==="sales"&&f.key==="kind"&&Boolean(editingInvoiceId)} value={draft[f.key]||""} onChange={e=>put(f.key,e.target.value)}>
                    <option value="">Seçiniz</option>{f.options?.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>:["amount","purchasePrice","salePrice","campaignPrice"].includes(f.key)?<DukkanMoneyInput className={inputClass} required={f.required} value={draft[f.key]??""} onValueChange={v=>put(f.key,v)}/>:<input className={inputClass} type={f.type||"text"}
                     min={f.key==="stock"?"0":undefined}
                     step={f.key==="stock"?"0.001":f.type==="number"?"any":undefined}
                     placeholder={f.key==="stock"?"0":undefined}
                     required={f.required} value={draft[f.key]??(section==="sales"&&f.key==="date"&&!editingInvoiceId?purchaseInvoiceNow().date:"")} onChange={e=>put(f.key,e.target.value)}/>}
                  </label>}
                  {section==="products"&&f.key==="salePrice"&&
                     <DukkanCampaignPriceControl salePrice={draft.salePrice||""}
                       campaignPrice={draft.campaignPrice||""} enabled={newProductCampaignEnabled}
                       disabled={busy} onToggle={setNewProductCampaignEnabled}
                       onChange={value=>setDraft(current=>({...current,campaignPrice:value}))}/>}
                </div>)}
              </div>
              {productPriceBox&&<DukkanNewProductProfitPanel
                purchasePrice={draft.purchasePrice||""}
                salePrice={draft.salePrice||""}
                campaignPrice={newProductCampaignEnabled?draft.campaignPrice||"":""}
                vat={newProductVat}
                selection={newProductMarkup}
                customMarkup={newProductCustomMarkup}
                disabled={busy}
                onPriceChange={put}
                onVatChange={changeNewProductVat}
                onSelect={selectNewProductMarkup}
                onManualRateChange={changeNewProductCustomMarkup}
              >
                <DukkanCampaignPriceControl salePrice={draft.salePrice||""}
                  campaignPrice={draft.campaignPrice||""} enabled={newProductCampaignEnabled}
                  disabled={busy} onToggle={setNewProductCampaignEnabled}
                  onChange={value=>setDraft(current=>({...current,campaignPrice:value}))}/>
              </DukkanNewProductProfitPanel>}
              {section==="products"&&<div className={"min-w-0 space-y-4 "+(productPriceBox?"":"mt-5")}>
                <div onDragEnter={productImagesDragEnter} onDragOver={productImagesDragOver}
                  onDragLeave={productImagesDragLeave} onDrop={productImagesDrop}
                  className={"rounded-2xl border bg-white p-4 transition-colors "+(draggingProductImages
                    ?"border-sky-500 bg-sky-50 ring-2 ring-sky-200":"border-[#d7e7fa]")}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-extrabold text-[#122b4f]">Ürün Görselleri</h4>
                      <p className="text-xs text-slate-500">Otomatik: 1600 × 1600 px (1:1) · En fazla 6 fotoğraf · JPG, PNG veya WebP · İlk görsel kapaktır.</p>
                    </div>
                    <button type="button" disabled={busy||processingProductImages||productImages.length>=6}
                      onClick={()=>productImageFileInput.current?.click()}
                      className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-[#e9f4ff] px-4 py-2.5 text-xs font-bold text-[#145595] hover:bg-[#dcedff] disabled:cursor-not-allowed disabled:opacity-50">
                      <ImagePlus size={17}/> {productImages.length>=6?"Görsel Sınırına Ulaşıldı":"Görsel Ekle"}
                    </button>
                    <input ref={productImageFileInput} type="file" accept="image/jpeg,image/png,image/webp"
                      multiple className="sr-only"
                      onChange={e=>{void addProductImages(Array.from(e.target.files||[]));e.target.value="";}}/>
                  </div>
                  <div className={"grid min-h-28 place-content-center gap-2 rounded-xl border-2 border-dashed px-3 py-5 text-center text-sm "+(draggingProductImages
                    ?"border-sky-400 bg-sky-100 text-sky-800":"border-slate-200 bg-slate-50 text-slate-500")}>
                    {processingProductImages?<Loader2 className="mx-auto animate-spin" size={25}/>:
                      <UploadCloud className="mx-auto text-[#356a9c]" size={27}/>}
                    <strong>{processingProductImages?"Görseller 1600 × 1600 boyutuna getiriliyor...":draggingProductImages
                      ?"Görselleri buraya bırakın":"Görselleri sürükleyip buraya bırakın"}</strong>
                    <span className="text-xs">{productImages.length} / 6 görsel · Sürükleyin veya Görsel Ekle ile seçin</span>
                  </div>
                  {productImages.length>0&&<div className="mt-3 flex flex-wrap gap-3">
                    {productImages.map((image,i)=><div key={i} className="relative h-28 w-28 overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <img src={image} alt={"Ürün görseli "+(i+1)} className="h-full w-full object-contain"/>
                      <button type="button" disabled={processingProductImages||busy}
                        onClick={()=>setProductImages(old=>old.filter((_,n)=>i!==n))}
                        className="absolute right-1 top-1 rounded-full bg-white p-1 text-red-600 shadow disabled:opacity-50" aria-label={"Görseli kaldır "+(i+1)}>
                        <Trash2 size={14}/></button>
                      {i===0?<span className="absolute bottom-1 left-1 rounded bg-[#112e51] px-2 py-0.5 text-[10px] text-white">Kapak</span>:null}
                    </div>)}
                  </div>}
                </div>
                <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#cbdcf0] bg-[#eef6ff] p-4">
                  <input type="checkbox" checked={publishToB2B} onChange={e=>setPublishToB2B(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-[#145595]"/>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-sm font-extrabold text-[#12345d]">
                      <Link2 size={18}/> Çalışkan B2B'de Yayınla
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-slate-600">
                      Açıkken ürün B2B web ve mobil kataloğunda görünür. Kapatıldığında B2B kaydı taslak olur, ürün ve stok bağlantısı korunur.
                      Yayın için en az bir görsel gereklidir.
                    </span>
                  </span>
                </label>
              </div>}
              </div>
              {["sales","purchases"].includes(section)&&<DukkanShippingType base={base} value={draft.shippingType||""} onChange={v=>setDraft(old=>({...old,shippingType:v,shippingCarrierName:v===old.shippingType?old.shippingCarrierName:"",shippingCostPayer:v===old.shippingType?old.shippingCostPayer:"",shippingCostAmount:v===old.shippingType?old.shippingCostAmount:"",freightCompanyId:v.trim().toLocaleLowerCase("tr-TR")==="ambar"?old.freightCompanyId:""}))} freightCompanyId={section==="sales"&&draft.kind!=="sale_return"?String(draft.freightCompanyId||""):undefined} onFreightCompanyChange={section==="sales"&&draft.kind!=="sale_return"?v=>put("freightCompanyId",v):undefined} packageCount={draft.packageCount||""} onPackageCountChange={v=>put("packageCount",v)} carrierName={draft.shippingCarrierName||""} onCarrierChange={v=>put("shippingCarrierName",v)} shippingCost={section==="sales"&&draft.kind!=="sale_return"?{payer:draft.shippingCostPayer||"",amount:draft.shippingCostAmount||"",onChange:(payer,amount)=>setDraft(old=>({...old,shippingCostPayer:payer,shippingCostAmount:amount})),required:!editingInvoiceId}:undefined} disabled={busy}/>}
              {["sales","purchases"].includes(section)&&<p className="mt-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-900">{editingInvoiceId?"Mevcut fatura numarası korunur. Düzenleme stok ve cari hareketlerine yansır.":"Fatura Numarası: Kaydettiğinizde sistem tarafından benzersiz 14 haneli rakam atanacaktır."}</p>}
              {["sales","purchases","orders"].includes(section)&&<div className="mt-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h4 className="text-sm font-bold">Ürün Kalemleri</h4>
                  {section!=="orders"&&<div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[#e9f3ff] px-3 py-2 text-xs font-bold text-[#174777]">Toplam miktar: {invoiceQuantityLabel}</span>
                    <span className="text-xs font-semibold text-slate-600">Tüm satırlara KDV:</span>
                    {["0","10","20"].map(rate=><button key={rate} type="button" disabled={busy} aria-pressed={lines.every(l=>Number(l.taxRate)===Number(rate))} onClick={()=>setLines(old=>old.map(l=>({...l,taxRate:rate})))} className={"rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-40 "+(lines.every(l=>Number(l.taxRate)===Number(rate))?"border-[#122a51] bg-[#122a51] text-white":"border-slate-200 bg-white text-[#174777] hover:bg-sky-50")}>%{rate}</button>)}
                  </div>}
                </div>
                <div className="dukkan-invoice-lines space-y-2">
                {lines.map((l,i)=><div className="dukkan-invoice-row" key={i}>
                  <div className="dukkan-line-product"><span className="dukkan-line-label">Stoktan ürün seçimi</span>
                    {["sales","purchases"].includes(section)?<DukkanInvoicePicker kind="product" items={products} value={l.productId} onChange={v=>updateLine(i,"productId",v)} onSelectMany={ids=>applyInvoiceProductSelection(i,ids)} maxSelection={201-lines.length} disabled={busy} className="dukkan-line-picker" storeId={storeId} partyId={draft.partyId||""} priceKind={section==="purchases"?"purchase":"sale"} onRefreshProducts={canManage&&isWriter?refreshInvoiceProducts:undefined}/>:<select aria-label="Ürün" className={inputClass} value={l.productId} required onChange={e=>updateLine(i,"productId",e.target.value)}>
                      <option value="">Ürün seç</option>{productOpts.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>}
                    <DukkanInvoiceStockWarning warning={stockWarnings.get(l.productId)}/>
                  </div>
                  <label className="dukkan-line-field"><span className="dukkan-line-label">Miktar</span>
                    <input aria-label="Miktar" className={inputClass} required min={wholePieceQuantity(l)?"1":"0.001"} step={wholePieceQuantity(l)?"1":"0.001"} inputMode={wholePieceQuantity(l)?"numeric":"decimal"} type="number" value={l.quantity} onChange={e=>updateLine(i,"quantity",e.target.value)} onBlur={e=>updateLine(i,"quantity",normalizeInvoiceQuantity(e.currentTarget.value))}/>
                  </label>
                  <label className="dukkan-line-field"><span className="dukkan-line-label">Birim Fiyatı (TL)</span>
                    <DukkanMoneyInput aria-label="Birim Fiyatı (TL)" className={inputClass} required min="0" value={l.unitPrice} onValueChange={v=>updateLine(i,"unitPrice",v)}/>
                  </label>
                  <label className="dukkan-line-field"><span className="dukkan-line-label">KDV (%)</span>
                    {section!=="orders"?<select aria-label="KDV (%)" className={inputClass} value={["0","10","20"].includes(String(Number(l.taxRate)))?String(Number(l.taxRate)):l.taxRate} onChange={e=>updateLine(i,"taxRate",e.target.value)}>
                      {["0","10","20"].map(rate=><option key={rate} value={rate}>%{rate}</option>)}
                      {!["0","10","20"].includes(String(Number(l.taxRate)))&&<option value={l.taxRate}>%{l.taxRate} (mevcut)</option>}
                    </select>:<span className="text-xs text-slate-500">—</span>}
                  </label>
                  <div className="dukkan-line-total"><span className="dukkan-line-label">Tutar (TL)</span>
                    <output className="dukkan-line-total-value">{currency(Number(l.quantity||0)*Number(l.unitPrice||0)*(1+Number(section==="orders"?0:l.taxRate||0)/100))}</output>
                  </div>
                  <div className="dukkan-line-action"><span className="dukkan-line-label">İşlem</span><button type="button" disabled={busy||lines.length===1} onClick={()=>setLines(old=>old.filter((_,n)=>n!==i))} aria-label="Kalemi sil" title="Kalemi kaldır"><Trash2 size={15}/> Kaldır</button></div>
                </div>)}
                </div>
                <div className="mt-2 flex items-center justify-between gap-3"><button type="button" className="rounded-lg border bg-white px-3 py-2 text-xs font-semibold" disabled={busy||lines.length>=200} onClick={()=>setLines(old=>old.length<200?[...old,{...NEW_LINE}]:old)}>+ Ürün satırı</button><div className="flex flex-wrap items-center justify-end gap-3">{section!=="orders"&&<span className="text-xs font-semibold text-slate-600">Toplam miktar: {invoiceQuantityLabel}</span>}<strong className="text-sm">Toplam: {currency(total)}</strong></div></div>
              </div>}
              <div className="mt-4 flex flex-wrap justify-end gap-2">{standaloneInvoiceCreate&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm("Kaydedilmemiş fatura bilgileri silinsin mi?"))goModule(section);}} className="rounded-xl border bg-white px-4 py-3 text-sm font-bold">Vazgeç</button>}{["sales","purchases"].includes(section)&&!editingInvoiceId&&(!draft.kind||draft.kind===(section==="purchases"?"purchase":"sale"))&&(section==="sales"||canAccount)&&<button type="button" disabled={busy} onClick={()=>void saveDraftInvoice()} className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-bold text-[#123d70] disabled:opacity-40"><FileText size={17}/> Taslağa Kaydet</button>}{["sales","purchases"].includes(section)&&draft.shippingType&&<button type="submit" data-shipping-print="yes" disabled={busy} className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-bold text-[#123d70] disabled:opacity-40"><FileText size={17}/> Kaydet ve Barkod Etiketi Yazdır</button>}<button type="submit" disabled={busy||(section==="products"&&processingProductImages)} className={buttonClass}>{busy?"Kaydediliyor...":editingInvoiceId?"Değişiklikleri Kaydet":"Kaydet ve İşle"}</button></div>
            </form>}
            {section==="banks"&&isWriter&&<div className="mb-4 grid gap-3 md:grid-cols-2">
              <form className="rounded-xl border p-3" onSubmit={e=>{e.preventDefault();void submitSpecial("banks",{name:draft.newBank,iban:draft.newIban});}}><h3 className="mb-2 text-sm font-bold">Yeni banka hesabı</h3><input className={inputClass+" mb-2"} placeholder="Banka adı" required value={draft.newBank||""} onChange={e=>put("newBank",e.target.value)}/><input className={inputClass+" mb-2"} placeholder="IBAN (opsiyonel)" value={draft.newIban||""} onChange={e=>put("newIban",e.target.value)}/><button disabled={busy} className={buttonClass}>Banka Ekle</button></form>
              <div className="rounded-xl border p-3"><h3 className="mb-2 text-sm font-bold">Banka bakiyeleri</h3>{banks.map(b=><p key={b.id} className="flex justify-between border-b py-2 text-sm"><span>{b.name}</span><strong>{currency(b.balance)}</strong></p>)}</div>
            </div>}
            {isCariSection&&<section className="mb-4 rounded-2xl border border-[#dce7f4] bg-[#f6faff] p-4" aria-label="Cari liste arama ve filtreleri">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(220px,290px)]">
                <label className="relative block min-w-0">
                  <span className="mb-1.5 block text-xs font-bold text-[#254c7c]">Cari ara</span>
                  <Search size={18} aria-hidden="true" className="pointer-events-none absolute bottom-3.5 left-3 text-slate-500"/>
                  <input type="search" className={inputClass+" pl-10"} value={cariSearch}
                    onChange={e=>setCariSearch(e.target.value)}
                    placeholder="Firma adı, cari no, hesap kodu, telefon..." aria-label="Cari hesap araması"/>
                </label>
                <label className="block min-w-0">
                  <span className="mb-1.5 block text-xs font-bold text-[#254c7c]">Sırala / filtrele</span>
                  <select className={inputClass} aria-label="Cari sıralama ve bakiye filtresi" value={cariFilter}
                    onChange={e=>setCariFilter(e.target.value as "az"|"debtor"|"creditor"|"recent")}>
                    <option value="az">A'dan Z'ye</option>
                    <option value="debtor">Borçlu Cariler</option>
                    <option value="creditor">Alacaklı Cariler</option>
                    <option value="recent">Son İşlem Yapılan Cariler</option>
                  </select>
                </label>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                {displayed.length} hesap listeleniyor · Cari kartına tıklayarak bilgilerini düzenleyebilirsiniz.
                {section==="parties"&&rows.some(item=>item.type==="both")?
                  " · Eski Müşteri / Tedarikçi kayıtları burada korunur; karttan türü değiştirilebilir.":""}
              </p>
            </section>}
            {section==="products"&&!standaloneProductCreate&&<div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-100 bg-[#f1f8ff] px-4 py-3 text-xs text-[#235681]">
              <span className="flex items-center gap-2 font-semibold">
                <CheckCircle2 size={16} className="shrink-0 text-emerald-600"/>
                Çalışkan B2B'de Yayında:
                <strong className="text-sm font-extrabold tabular-nums">
                  {productCounts?.storeId===storeId?productCounts.publishedB2B.toLocaleString("tr-TR"):"—"}
                </strong>
                ürün
              </span>
              <span className="flex items-center gap-2 font-semibold sm:ml-auto">
                <Package size={16} className="shrink-0 text-[#17649f]"/>
                Çalışkan Dükkân:
                <strong className="text-sm font-extrabold tabular-nums">
                  {productCounts?.storeId===storeId?productCounts.dukkanTotal.toLocaleString("tr-TR"):"—"}
                </strong>
                ürün
              </span>
            </div>}
            {section==="products"&&!standaloneProductCreate&&selectedCategory&&<div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-[#174777]"><span><strong>Kategori:</strong> {selectedCategory.name} · {matchingProducts.length} ürün</span><div className="flex gap-3"><button type="button" className="text-xs font-bold underline" onClick={()=>{setSelectedProductIds(new Set());goModule("products",storeId,null,true);}}>Kategorilere Dön</button><button type="button" className="text-xs font-bold underline" onClick={()=>{setSelectedProductIds(new Set());goModule("products");changeToolbar({page:1});}}>Tüm Ürünler</button></div></div>}
            {section==="products"&&!standaloneProductCreate&&<DukkanProductToolbar value={productToolbar} onChange={changeToolbar}
              onClear={()=>setProductToolbar({...DEFAULT_PRODUCT_TOOLBAR})}
              page={pagedProducts} totalProducts={selectedCategory?categoryRows.filter(row=>categoryKey(row.category)===selectedCategory.key).length:rows.length}/>}
            {section==="products"&&!standaloneProductCreate&&canManage&&<div aria-label="Toplu ürün işlemleri"
              className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-sky-100 bg-[#f5f9ff] p-3">
              <span className="mr-2 text-xs font-bold text-[#1c4a7d]">
                {selectedProductIds.size?selectedProductIds.size+" ürün seçildi":"İşlem için ürün seçin"}
              </span>
              <button type="button" disabled={bulkProductBusy||Boolean(publishingId)||productImageQualityBusy}
                onClick={()=>void autoFitProductImages()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40">
                <ImagePlus size={14}/>
                {productImageQualityBusy
                  ? "Görseller düzeltiliyor "+(productImageQualityProgress?.done||0)+"/"+(productImageQualityProgress?.total||0)
                  : "Küçük görselleri düzelt"}
              </button>
              {productImageQualityProgress&&!productImageQualityBusy&&<span className="text-xs font-semibold text-emerald-700">
                {productImageQualityProgress.fixed+" düzeltildi · "+productImageQualityProgress.failed+" atlandı"}
              </span>}
              <button type="button" disabled={!selectedProductIds.size||bulkProductBusy||Boolean(publishingId)}
                onClick={()=>void bulkProductAction("publish")}
                className="rounded-lg bg-[#122a51] px-3 py-2 text-xs font-bold text-white hover:bg-[#21518e] disabled:opacity-40">
                B2B'de Yayınla</button>
              <button type="button" disabled={!selectedProductIds.size||bulkProductBusy||Boolean(publishingId)}
                onClick={()=>void bulkProductAction("unpublish")}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-40">
                Yayından Kaldır</button>
              <button type="button" disabled={!selectedProductIds.size||bulkProductBusy||Boolean(publishingId)}
                onClick={()=>void bulkProductAction("archive")}
                className="rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-50 disabled:opacity-40">Arşivle</button>
              <button type="button" disabled={!selectedProductIds.size||bulkProductBusy||Boolean(publishingId)}
                onClick={()=>void bulkProductAction("restore")}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40">Arşivden Çıkar</button>
              <button type="button" disabled={!selectedProductIds.size||bulkProductBusy||Boolean(publishingId)}
                onClick={()=>void bulkProductAction("delete")}
                className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-40">Sil</button>
              <button type="button" disabled={!selectedProductIds.size||bulkProductBusy||Boolean(publishingId)} onClick={()=>void bulkProductAction("backorder_on")} className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-40">Stok Tükenince Satışa Devam Et</button>
              <button type="button" disabled={!selectedProductIds.size||bulkProductBusy||Boolean(publishingId)} onClick={()=>void bulkProductAction("backorder_off")} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-40">Stoksuz Satışı Kapat</button>
              {selectedProductIds.size>0&&<button type="button" onClick={()=>setSelectedProductIds(new Set())}
                className="ml-auto text-xs font-semibold text-sky-800 underline">Seçimi Temizle</button>}
              {bulkProductBusy&&<span role="status" className="text-xs text-slate-500">İşleniyor...</span>}
            </div>}
            {isCariSection&&isManager&&canAccount&&<div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#dce7f4] bg-white px-4 py-3" aria-label="Toplu cari hesap işlemleri">
              <span className="mr-2 text-xs font-bold text-[#24466a]">{selectedCariCount} / {visibleCariIds.length} cari seçili</span>
              <button type="button" disabled={!visibleCariIds.length||bulkCariBusy}
                onClick={()=>setSelectedCariIds(previous=>new Set([...previous,...visibleCariIds]))}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Görünenlerin Tümünü Seç</button>
              <button type="button" disabled={!selectedCariCount||bulkCariBusy}
                onClick={()=>setSelectedCariIds(previous=>new Set([...previous].filter(id=>!visibleCariIds.includes(id))))}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Seçimi Kaldır</button>
              <button type="button" disabled={!selectedCariCount||bulkCariBusy}
                onClick={()=>void clearSelectedCariMovements()}
                className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-800 disabled:opacity-40">
                {bulkCariBusy?"Temizleniyor...":"Seçilenlerin Cari Hareketlerini Temizle"}
              </button>
              <button type="button" disabled={!selectedCariCount||bulkCariBusy}
                onClick={()=>void deleteCariCards(displayed.filter(row=>selectedCariIds.has(String(row.id))))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-800 hover:bg-red-100 disabled:opacity-40">
                <Trash2 size={14}/> Seçili Cari Kartları Sil
              </button>
              <span className="text-xs text-slate-500">Kart silme yalnızca hareketi ve belgesi olmayan cariler için geçerlidir.</span>
            </div>}
            {section==="stock"&&<DukkanStockWorkspace
              key={storeId}
              storeId={storeId}
              base={base}
              products={products as StockProduct[]}
              canManage={canManageStock}
              canReconcile={["owner","manager","accountant"].includes(String(currentStore?.role))}
              onChanged={()=>setRefresh(value=>value+1)}
            />}
            {invoiceList&&<div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full max-w-xl">
                <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
                <input type="search" aria-label="Fatura ara" placeholder={section==="sales"&&isAdmin?"Fatura no, sipariş no veya cari firma adı ile ara...":"Fatura numarası veya cari firma adı ile ara..."} maxLength={160} className={inputClass+" w-full pl-10 pr-12 [&::-webkit-search-cancel-button]:appearance-none"} value={invoiceSearch} onChange={e=>setInvoiceSearch(e.target.value)}/>
                {invoiceSearch&&<button type="button" aria-label="Aramayı temizle" title="Aramayı temizle" onClick={()=>setInvoiceSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={17}/></button>}
              </div>
              {searching&&<span role="status" className="text-xs font-semibold text-slate-500">{searchLoading?"Aranıyor...":searchError?"Arama başarısız":displayed.length+" eşleşen kayıt"}</span>}
            </div>}
            {section==="sales"&&invoiceList&&isAdmin&&b2bOrders.isError&&<p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{(b2bOrders.error as Error).message} <button type="button" className="font-bold underline" onClick={()=>void b2bOrders.refetch()}>Tekrar dene</button></p>}
            {section!=="stock"&&!(standaloneInvoiceCreate&&["sales","purchases"].includes(section))&&!(standaloneProductCreate&&section==="products")&&<div className="overflow-x-auto rounded-2xl border border-[#e8eef7]">
              <table className={"w-full border-collapse text-left text-sm "+(section==="products"?"min-w-[1120px]":isCariSection?"min-w-[940px] table-fixed !text-xs":"min-w-[650px]")}>
                {isCariSection&&<colgroup>{isManager&&canAccount&&<col className="w-[30px]"/>}<col className="w-[65px]"/><col className="w-[82px]"/><col/><col className="w-[88px]"/><col className="w-[105px]"/><col className="w-[118px]"/><col className="w-[123px]"/>{isWriter&&canAccount&&<col className={isManager?"w-[148px]":"w-[96px]"}/>}</colgroup>}
                 <thead className="bg-[#f0f5fc] text-xs font-bold text-[#58708d]"><tr>
                  {isCariSection&&isManager&&canAccount&&<th className="px-1 py-2 text-center">
                    <input type="checkbox" className="h-4 w-4 accent-[#174b83]"
                      aria-label="Listelenen tüm carileri seç"
                      checked={visibleCariIds.length>0&&visibleCariIds.every(id=>selectedCariIds.has(id))}
                      disabled={!visibleCariIds.length||bulkCariBusy}
                      onChange={event=>setSelectedCariIds(previous=>{
                        const next=new Set(previous);
                        for(const id of visibleCariIds)event.target.checked?next.add(id):next.delete(id);
                        return next;
                      })}/>
                  </th>}
                  {section==="products"&&canManage&&<th className="w-10 px-2 py-3 text-center">
                    <input type="checkbox" className="h-4 w-4 accent-[#174b83]"
                      aria-label="Görünen sayfadaki tüm ürünleri seç"
                      checked={pagedProducts.rows.some(v=>v._source!=="b2b")&&
                        pagedProducts.rows.filter(v=>v._source!=="b2b").every(v=>selectedProductIds.has(String(v.id)))}
                      disabled={!pagedProducts.rows.some(v=>v._source!=="b2b")||bulkProductBusy}
                      onChange={event=>setSelectedProductIds(event.target.checked
                        ?new Set(pagedProducts.rows.filter(v=>v._source!=="b2b").slice(0,100).map(v=>String(v.id))):new Set())}/>
                  </th>}
                  {(section==="products"?["Görsel","Stok Kodu","Ürün","Barkod","Miktar","Alış","Satış","B2B Durumu"]:
                    isCariSection?["Cari No","Hesap Kodu","Cari Adı","İl","Türü","Telefon","Bakiye"]:
                    ["sales","purchases","overview"].includes(section)?["Fatura No","Cari","Tür","Toplam",section==="purchases"?"Tarih / Saat":"Tarih"]:
                    section==="orders"?["Sipariş No","Cari","Tür","Durum"]:
                    section==="instruments"?["Belge No","Cari","Tür","Tutar","Vade","Durum"]:
                    section==="banks"?["Tarih","Banka","İşlem","Tutar"]:
                    ["Tarih","Cari","Borç","Alacak","Açıklama"]).map(h=><th key={h} className={"font-semibold "+(isCariSection?"px-2 py-2 "+(h==="Bakiye"?"text-right":"text-left"):"px-4 py-4")}>{h}</th>)}
                  {(section==="sales"||section==="purchases"||section==="instruments"||(section==="products"&&canManage))&&<th className="px-3 py-3">İşlem</th>}
                  {isCariSection&&isWriter&&canAccount&&<th className="bg-[#f0f5fc] px-2 py-2 text-center">İşlemler</th>}
                </tr></thead>
                <tbody>{tableRows.map(r=><tr key={String(r._source||section)+":"+String(r.id)}
                  className={"group border-t border-[#edf1f7] hover:bg-[#f7faff] "+((section==="products"&&canManage&&(r._source!=="b2b"||(isAdmin&&!r.linked_to_store)))||(isCariSection&&isWriter&&canAccount)?"cursor-pointer":"")}
                  tabIndex={isCariSection&&isWriter&&canAccount?0:undefined}
                  aria-label={isCariSection&&isWriter&&canAccount?String(r.name||"Cari")+" hesabını düzenle":undefined}
                  onKeyDown={event=>{
                    if(!isCariSection||!isWriter||!canAccount||event.target!==event.currentTarget)return;
                    if(event.key==="Enter"||event.key===" "){event.preventDefault();editCari(r);}
                  }}
                  onClick={event=>{
                    if((event.target as HTMLElement).closest("button,a,input,select,textarea"))return;
                    if(isCariSection){if(isWriter&&canAccount)editCari(r);return;}
                    if(section!=="products"||!canManage||(r._source==="b2b"&&(!isAdmin||r.linked_to_store)))return;
                    void editProduct(r);
                  }}>
                  {isCariSection&&isManager&&canAccount&&<td className="px-1 py-1.5 text-center align-middle">
                    <input type="checkbox" className="h-4 w-4 accent-[#174b83]"
                      aria-label={String(r.name||"Cari")+" hesabını seç"}
                      checked={selectedCariIds.has(String(r.id))}
                      disabled={bulkCariBusy}
                      onClick={event=>event.stopPropagation()}
                      onChange={event=>setSelectedCariIds(previous=>{
                        const next=new Set(previous);
                        if(event.target.checked)next.add(String(r.id));else next.delete(String(r.id));
                        return next;
                      })}/>
                  </td>}
                  {section==="products" ? <>
                    {canManage&&<td className="w-10 px-2 py-2 text-center">
                      {r._source!=="b2b"&&<input type="checkbox" className="h-4 w-4 accent-[#174b83]"
                        aria-label={String(r.name||"Ürün")+" seç"}
                        checked={selectedProductIds.has(String(r.id))}
                        disabled={bulkProductBusy}
                        onClick={event=>event.stopPropagation()}
                        onChange={event=>setSelectedProductIds(previous=>{
                          const next=new Set(previous);
                          if(event.target.checked)next.add(String(r.id));
                          else next.delete(String(r.id));
                          return next;
                        })}/>}
                    </td>}
                    <td className="px-3 py-2">
                      <DukkanProductThumbnailDrop
                        key={storeId+":"+String(r._source||"dukkan")+":"+String(r.id)}
                        productName={String(r.name||"Ürün")}
                        imageUrl={typeof r.image_url==="string"?r.image_url:null}
                        enabled={Boolean(canManage)&&!r.archived_at&&!r.deleted_at&&
                          (r._source!=="b2b"||(Boolean(isAdmin)&&!r.linked_to_store))}
                        endpoint={r._source==="b2b"
                          ?base+"/catalog/b2b/"+encodeURIComponent(String(r._b2bId))+"/thumbnail"
                          :base+"/products/"+encodeURIComponent(String(r.id))+"/thumbnail"}
                        onSaved={()=>{
                          setNotice(String(r.name||"Ürün")+" küçük görseli kaydedildi.");
                          setError("");
                          setRefresh(value=>value+1);
                        }}
                        onError={message=>setError(String(r.name||"Ürün")+": "+message)}
                      />
                    </td>
                    {[r.sku,r.name,r.barcode,formatProductQuantity(r.stock),
                      r._source==="b2b"?"—":currency(r.purchase_price),
                      currency(r.sale_price)].map((v,i)=>
                      <td key={i} className={i===1?"min-w-[200px] px-4 py-3.5":"whitespace-nowrap px-4 py-3.5"}>
                        {i===1&&canManage&&(r._source!=="b2b"||(isAdmin&&!r.linked_to_store))?
                          <button type="button" className="max-w-[420px] text-left font-semibold text-[#123b6b] hover:underline focus-visible:rounded focus-visible:outline-2 focus-visible:outline-sky-500"
                            disabled={editingLoading} onClick={()=>void editProduct(r)}
                            aria-label={String(r.name||"Ürün")+" içeriğini düzenle"}>{fmt(v)}</button>:
                          fmt(v)}
                      </td>)}
                    <td className="min-w-[153px] px-3 py-3">
                      {(()=>{
                        const published=r._source==="b2b"?r.is_active!==false:Boolean(r.publish_b2b);
                        const allowed=canManage&&(r._source!=="b2b"||(isAdmin&&!r.linked_to_store));
                        const identity=(r._source==="b2b"?"b2b:":"dukkan:")+
                          (r._source==="b2b"?String(r._b2bId):String(r.id));
                        return <div className="flex flex-col items-start gap-1.5">
                          {r.archived_at&&<span className="rounded-lg bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-900">Arşivlendi</span>}
                          {r._source==="b2b"?<span className="text-[10px] font-semibold text-sky-700">B2B Kataloğu</span>:null}
                          {allowed?
                            <button type="button" role="switch" aria-checked={published}
                              aria-label={String(r.name)+" B2B yayını "+(published?"açık":"kapalı")}
                              title={published?"B2B'de yayından kaldır":"B2B'de yayınla"}
                              disabled={busy||Boolean(publishingId)||bulkProductBusy||editingLoading}
                              onClick={event=>{event.stopPropagation();void togglePublication(r);}}
                              className={"inline-flex min-h-9 items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-50 "+
                                (published?"border-emerald-200 bg-emerald-50 text-emerald-800":"border-slate-200 bg-slate-100 text-slate-600")}>
                              <span className={"relative h-[19px] w-[35px] shrink-0 rounded-full transition-colors "+
                                (published?"bg-emerald-500":"bg-slate-400")}>
                                <span className={"absolute top-[3px] h-[13px] w-[13px] rounded-full bg-white shadow transition-[left] "+
                                  (published?"left-[19px]":"left-[3px]")}/>
                              </span>
                              {publishingId===identity?"Kaydediliyor":published?"Yayında":"Yayında Değil"}
                            </button>:
                            <span className={"rounded-lg px-2.5 py-1.5 text-xs font-bold "+
                              (published?"bg-emerald-100 text-emerald-800":"bg-slate-100 text-slate-600")}>
                              {published?"Yayında":"Yayında Değil"}
                            </span>}
                          {r._source==="b2b"&&r.linked_to_store?
                            <span className="text-[10px] text-amber-700">Başka mağazaya bağlı</span>:null}
                        </div>;
                      })()}
                    </td>
                  </>:(
                    isCariSection?[r.source_cari_no||"—",r.account_code||"—",String(r.name||"—"),r.city||"—",r.type==="both"?"Müşteri / Tedarikçi":r.type==="supplier"?"Tedarikçi":"Müşteri",r.phone||"—",r.balance==null?"—":(Number(r.balance)<0?"Alacak ":Number(r.balance)>0?"Borç ":"Bakiye ")+currency(Math.abs(Number(r.balance)))]:
                    ["sales","purchases","overview"].includes(section)?[r.imported_archive?String(r.invoice_no)+" · Arşiv (Ekstre)":r.b2b_order_id&&!r.b2bOrder?String(r.invoice_no)+" · B2B":r.invoice_no,r.party_name,typeLabel[r.kind]||r.kind,currency(r.grand_total),[r.issued_at?.slice(0,10),section==="purchases"&&r.issued_time?String(r.issued_time).slice(0,5):""].filter(Boolean).join(" ")]:
                    section==="orders"?[r.order_no,r.party_name,typeLabel[r.kind]||r.kind,r.status]:
                    section==="instruments"?[r.document_no,r.party_name,(r.kind==="cheque"?"Çek":"Senet")+" · "+(typeLabel[r.direction]||""),currency(r.amount),r.due_date?.slice(0,10),typeLabel[r.status]||r.status]:
                    section==="banks"?[String(r.created_at).slice(0,10),r.bank_name,r.type,currency(r.amount)]:
                    [String(r.created_at).slice(0,10),r.party_name,currency(r.debit),currency(r.credit),r.description]
                  ).map((v,i)=><td key={i} className={isCariSection?"px-2 py-1.5 align-middle leading-4 "+(i===6?"text-right tabular-nums whitespace-nowrap":i===5?"break-all tabular-nums":"break-words"):"whitespace-nowrap px-4 py-3.5"}>
                    {["sales","purchases"].includes(section)&&i===0?
                      <><button type="button" onClick={()=>navigate(r._source==="b2b-order"?"/dukkan?"+new URLSearchParams({tab:"orders",storeId,orderId:String(r.b2b_order_id)}).toString():invoiceRoute(r,"view"))}
                        className="text-left font-semibold text-blue-800 hover:underline"
                        aria-label={(r._source==="b2b-order"?"Siparişi aç: ":"Faturayı aç: ")+r.invoice_no}>{fmt(v)}</button>{r.b2bOrder&&<B2BOrderNote order={r.b2bOrder} invoiced={r._source!=="b2b-order"}/>}</>:isCariSection&&i===2?<div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><span className="min-w-0 break-words font-medium">{fmt(v)}</span>{r.is_b2b_customer===true&&<span className="inline-flex shrink-0 whitespace-nowrap rounded border border-yellow-200 bg-yellow-50 px-1 py-0.5 text-[9px] font-semibold leading-none text-yellow-900">B2B müşterisi</span>}</div>:isCariSection&&i===6?<span className={"font-semibold "+(Number(r.balance)>0?"text-[#174b83]":Number(r.balance)<0?"text-emerald-700":"text-slate-500")}>{fmt(v)}</span>:fmt(v)}
                  </td>)}
                  {(section==="sales"||section==="purchases")&&<td className="px-3 py-3">
                    <DukkanInvoiceActionMenu compact={section==="sales"}>
                      {r.b2bOrder&&<B2BOrderMenuItems order={r.b2bOrder} storeId={storeId} invoiced={r._source!=="b2b-order"} canInvoice={canReviseInvoice&&isWriter} canShip={isWriter} navigate={navigate} onAction={setB2BOrderAction} onError={setError}/>}
                      {r._source!=="b2b-order"&&<>
                      {["sales","purchases"].includes(section)&&<>
                        {canReviseInvoice&&<button type="button" onClick={()=>navigate(invoiceRoute(r,"edit"))}
                          aria-label={"Düzenle: "+r.invoice_no}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100">
                          <Pencil size={14}/> Düzenle
                        </button>}
                        {section==="sales"&&isWriter&&(!cashier||r.kind==="sale")&&<button type="button" onClick={()=>navigate(invoiceRoute(r,"copy"))}
                          aria-label={"Kopyala: "+r.invoice_no}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100">
                          <Copy size={14}/> Kopyala
                        </button>}
                      </>}
                      {canReviseInvoice&&<button type="button" onClick={()=>navigate(invoiceRoute(r,"delete"))} data-testid="invoice-delete-action"
                        aria-label={"Sil: "+r.invoice_no} title="Faturayı sil (stok ve cari etkisini geri al)"
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100">
                        <Trash2 size={14}/> Sil
                      </button>}
                      {!r.imported_archive&&(r.kind==="sale"||r.shipping_type||(r.b2b_order_id&&canReviseInvoice))&&<button type="button" onClick={()=>setShippingLabel({id:String(r.id),base,mode:"label"})} className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800"><FileText size={15}/> Barkod Etiketi Yazdır</button>}
                      {section==="sales"&&!r.imported_archive&&r.kind==="sale"&&<button type="button" onClick={()=>setShippingLabel({id:String(r.id),base,mode:"freight"})} className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800"><FileText size={15}/> Ambar Gönderim Belgesi</button>}
                      {section==="sales"&&canReviseInvoice&&!r.imported_archive&&r.kind==="sale"&&<>
                        <button type="button" onClick={()=>setInvoiceMail({base,id:String(r.id),kind:"invoice"})} className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800"><Mail size={15}/> Faturayı Mail Gönder</button>
                        {!r.b2b_order_id&&<button type="button" onClick={()=>setInvoiceMail({base,id:String(r.id),kind:"shipment"})} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800"><Truck size={15}/> Sevk Edildi</button>}
                      </>}
                      <button type="button" disabled={pdfBusyId!==null} onClick={()=>void exportPdf(r)}
                        title="Belgenin kaydedilmiş şablonla PDF çıktısını indir" aria-label={"PDF indir: "+r.invoice_no}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-40">
                        <Download size={15}/>{pdfBusyId===String(r.id)?"Hazırlanıyor...":"PDF İndir"}
                      </button>
                      <button type="button" disabled={pdfBusyId!==null} onClick={()=>void exportPdf(r,true)}
                        title="Kaydedilmiş form şablonuyla yazdır" aria-label={"Yazdır: "+r.invoice_no}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#235780] hover:bg-slate-50 disabled:opacity-40">
                        <FileText size={15}/> Yazdır
                      </button>
                      </>}
                    </DukkanInvoiceActionMenu>
                  </td>}
                  {section==="products"&&canManage&&<td className="px-3 py-3">
                    <button type="button" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-slate-100"
                      onClick={()=>editProduct(r)}>Düzenle</button>
                    {(r._source==="b2b"?isAdmin&&!r.linked_to_store&&r.is_active!==false:Boolean(r.publish_b2b))&&
                      <button type="button" disabled={busy||Boolean(publishingId)||bulkProductBusy||editingLoading}
                        aria-label={String(r.name)+" ürününü B2B'de yayından kaldır"}
                        onClick={event=>{event.stopPropagation();void togglePublication(r,false);}}
                        className="ml-1 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40">
                        Yayından Kaldır</button>}
                  </td>}
                  {isCariSection&&isWriter&&canAccount&&<td className="px-1.5 py-1.5 align-middle"><div className="flex flex-nowrap items-center justify-end gap-1">
                    <button type="button" aria-label={String(r.name)+" cari işlemlerini aç"}
                      onClick={event=>{event.stopPropagation();setSelectedCariAction(r);}}
                      className="inline-flex h-7 shrink-0 items-center justify-center gap-0.5 whitespace-nowrap rounded-md bg-[#122a51] px-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#1c4f8b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400">
                      İşlem Yap <ChevronRight size={12}/>
                    </button>
                    {isManager&&<button type="button" disabled={bulkCariBusy}
                      aria-label={String(r.name)+" cari kartını sil"} title="Cari kartı sil"
                      onClick={event=>{event.stopPropagation();void deleteCariCards([r]);}}
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-red-200 bg-red-50 px-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40">
                      <Trash2 size={12}/> Sil
                    </button>}
                  </div></td>}
                  {section==="instruments"&&<td className="px-3 py-3">{r.status==="pending"&&isWriter?<select className="rounded-md border p-1 text-xs" defaultValue="" onChange={e=>void updateInstrument(r,e.target.value)}><option value="" disabled>Durum değiştir</option><option value="settled">Tahsil/Ödendi</option><option value="bounced">Karşılıksız</option><option value="cancelled">İptal</option></select>:null}</td>}
                </tr>)}</tbody>
              </table>
              {tableRows.length===0&&<div className="py-10 text-center text-sm text-slate-500">
                {searching?(searchLoading?"Faturalar aranıyor...":searchError?<span role="alert" className="text-red-700">{searchError} <button type="button" onClick={()=>setRefresh(v=>v+1)} className="font-bold underline">Tekrar dene</button></span>:<>Aramanızla eşleşen kayıt bulunamadı. <button type="button" onClick={()=>setInvoiceSearch("")} className="font-bold text-[#17649f] underline">Aramayı temizle</button></>):section==="products"&&rows.length>0?
                  <>Filtrelerle eşleşen ürün bulunamadı.
                    <button type="button" onClick={()=>setProductToolbar({...DEFAULT_PRODUCT_TOOLBAR})}
                      className="ml-2 font-semibold text-[#17649f] underline">Filtreleri Temizle</button>
                  </>:"Henüz kayıt bulunmuyor."}
              </div>}
            </div>}
          </div>}
          <p className="mt-5 text-center text-xs leading-5 text-slate-500">Çalışkan Dükkan · Merkezi kayıtlar · PDF satış belgesi GİB e-Fatura veya e-Arşiv yerine geçmez.</p>
          </WorkspaceLayout>
          {b2bOrderAction&&<B2BOrderActionDialog key={b2bOrderAction.type+":"+b2bOrderAction.orderId} action={b2bOrderAction} storeId={storeId} onClose={()=>setB2BOrderAction(null)}/>}
          {invoiceMail&&<DukkanInvoiceMailDialog key={invoiceMail.base+":"+invoiceMail.id+":"+invoiceMail.kind} base={invoiceMail.base} invoiceId={invoiceMail.id} kind={invoiceMail.kind} onClose={()=>setInvoiceMail(null)}/>}
          {shippingLabel&&<DukkanShippingLabelDialog key={shippingLabel.base+":"+shippingLabel.id+":"+(shippingLabel.mode||"label")} base={shippingLabel.base} invoiceId={shippingLabel.id} mode={shippingLabel.mode} onClose={()=>setShippingLabel(null)}/>}
          {selectedCariAction&&isWriter&&canAccount&&(
            <DukkanCariActionsDrawer key={storeId+":"+String(selectedCariAction.id)}
              storeId={storeId}
              party={{id:selectedCariAction.id,name:String(selectedCariAction.name||""),type:selectedCariAction.type,
                source_cari_no:selectedCariAction.source_cari_no,account_code:selectedCariAction.account_code,
                balance:selectedCariAction.balance,phone:selectedCariAction.phone}}
              banks={banks.filter(b=>b.id!=null&&typeof b.name==="string").map(b=>({id:b.id,name:String(b.name)}))}
              canDelete={isManager}
              onClose={()=>setSelectedCariAction(null)}
              onUpdated={()=>setRefresh(n=>n+1)}
              onDeleted={()=>{setSelectedCariAction(null);setNotice("Cari hesap silindi.");setRefresh(n=>n+1);}}/>
          )}
        </>}
      </div>
    </div>
  );
}
