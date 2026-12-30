import {Activity, ArrowLeft, ArrowUpRight, BarChart3, Boxes, Building2, ChevronDown, ChevronRight, FolderTree, Clock3, FileText, Landmark, LayoutDashboard, LockKeyhole, Package, Plus, ReceiptText, RefreshCw, Settings2, ShieldCheck, Store, Users, Wallet, Truck} from "lucide-react";
import {useState} from "react";
import type {ReactNode} from "react";
import {AnimatePresence,motion,useReducedMotion} from "framer-motion";
import {tryGoBack} from "@/lib/navigation-history";

export type DukkanSection="overview"|"sales"|"sales-drafts"|"purchases"|"purchase-drafts"|"products"|"stock"|"orders"|"instruments"|"banks"|"parties"|"suppliers"|"logistics"|"freight"|"cargo"|"reports"|"settings"|"official-sales"|"official-purchases"|"official-stock";
const sections:Array<{key:DukkanSection;label:string;icon:typeof Store}>=[
 {key:"overview",label:"Genel Bakış",icon:LayoutDashboard},
 {key:"sales",label:"Satış Siparişleri",icon:ReceiptText},
 {key:"official-sales",label:"Satış Faturaları",icon:ReceiptText},
 {key:"purchases",label:"Satın Alma Siparişleri",icon:FileText},
 {key:"official-purchases",label:"Satın Alma Faturaları",icon:FileText},
 {key:"products",label:"Ürünler",icon:Package},
 {key:"stock",label:"Stok Hareketleri",icon:Boxes},
 {key:"orders",label:"Siparişler",icon:Clock3},
 {key:"instruments",label:"Çek ve Senetler",icon:Wallet},
 {key:"banks",label:"Bankalar",icon:Landmark},
 {key:"parties",label:"Cari Hesaplar",icon:Users},
 {key:"suppliers",label:"Tedarikçi Firmalar",icon:Truck},
 {key:"logistics",label:"Lojistik",icon:Truck},
 {key:"reports",label:"Raporlar",icon:BarChart3}
];

export function DukkanWorkspaceHeader(props:{
 logo?:string|null;stores:Array<{id:number|string;name:string}>;storeId:string;onStoreChange:(value:string)=>void;
 onRefresh:()=>void;isAdmin:boolean;isSuperAdmin:boolean;onNewStore:()=>void;
}){
 return <>
 <header className="mb-4 rounded-2xl bg-gradient-to-br from-[#102343] to-[#0e4568] p-3 text-white shadow-sm md:hidden" aria-label="Mağaza yönetimi">
  <div className="flex min-w-0 items-center gap-2">
   <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/10 text-sky-200"><Building2 size={21}/></span>
   <div className="min-w-0 flex-1">
    {props.stores.length>0?<div className="relative flex min-w-0 items-center">
      <select aria-label="Mağaza seç" className="w-full min-w-0 appearance-none truncate bg-transparent pr-5 text-sm font-bold text-white outline-none [&>option]:text-slate-900" value={props.storeId} onChange={e=>props.onStoreChange(e.target.value)}>{props.stores.map(shop=><option key={shop.id} value={shop.id}>{shop.name}</option>)}</select>
      <ChevronDown size={15} className="pointer-events-none absolute right-0 text-sky-200"/>
    </div>:<span className="block text-sm font-bold">Mağaza seçilmedi</span>}
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-200">
     <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400"/> Merkezi veri</span>
     {props.isSuperAdmin&&<span className="inline-flex items-center gap-1"><ShieldCheck size={11}/> Süper Yönetici</span>}
    </div>
   </div>
   {props.isAdmin&&<button type="button" onClick={props.onNewStore} className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl bg-sky-400 px-2.5 text-xs font-bold text-[#082341]"><Plus size={15}/> Mağaza</button>}
  </div>
  <div className="mt-2 flex items-center justify-end gap-2 border-t border-white/10 pt-2">
   <span className="mr-auto flex items-center gap-1 text-[10px] text-sky-100"><ShieldCheck size={12}/> Rol tabanlı erişim</span>
   <button type="button" className="grid h-8 w-8 place-items-center rounded-lg bg-white/10" aria-label="Önceki sayfaya dön" onClick={()=>{tryGoBack();}}><ArrowLeft size={15}/></button>
   <button type="button" className="grid h-8 w-8 place-items-center rounded-lg bg-white/10" aria-label="Verileri yenile" onClick={props.onRefresh}><RefreshCw size={15}/></button>
  </div>
 </header>
 <header className="relative mb-6 hidden overflow-hidden rounded-[28px] bg-[#0d203d] px-5 py-7 text-white shadow-[0_18px_50px_rgba(13,32,61,0.18)] sm:px-8 sm:py-8 md:block">
  <div className="pointer-events-none absolute -right-10 -top-28 h-80 w-80 rounded-full bg-cyan-500/20 blur-3xl"/>
  <div className="pointer-events-none absolute bottom-[-130px] left-1/4 h-60 w-80 rounded-full bg-blue-600/25 blur-3xl"/>
  <div className="relative flex flex-wrap items-center justify-between gap-5">
   <div className="flex items-center gap-4">
    {props.logo?<img src={props.logo} alt="Çalışkan Dükkan" className="h-16 w-16 rounded-[20px] border border-white/20 bg-white object-contain shadow-xl"/>:
    <span className="grid h-16 w-16 place-items-center rounded-[20px] bg-gradient-to-br from-sky-400 to-blue-700 shadow-xl"><Store size={30}/></span>}
    <div><span className="mb-1 inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-sky-300"><Activity size={12}/> İŞLETME YÖNETİMİ</span>
     <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Çalışkan Dükkan</h1>
     <p className="mt-1 text-xs text-slate-300 sm:text-sm">Satış, stok, finans ve ekip — tek merkezde</p>
    </div>
   </div>
   <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
    {props.stores.length>0&&<label className="flex min-w-[180px] flex-1 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 sm:flex-none">
     <Building2 size={16} className="shrink-0 text-sky-200"/>
     <select aria-label="Mağaza seç" className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-white outline-none [&>option]:text-slate-900" value={props.storeId} onChange={e=>props.onStoreChange(e.target.value)}>{props.stores.map(shop=><option key={shop.id} value={shop.id}>{shop.name}</option>)}</select>
    </label>}
    <button type="button" className="rounded-xl border border-white/20 bg-white/10 p-3 transition hover:bg-white/20" aria-label="Önceki sayfaya dön" title="Önceki sayfaya dön" onClick={()=>{tryGoBack();}}><ArrowLeft size={17}/></button>
    <button className="rounded-xl border border-white/20 bg-white/10 p-3 transition hover:bg-white/20" onClick={props.onRefresh} aria-label="Verileri yenile"><RefreshCw size={17}/></button>
    {props.isAdmin&&<button className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-3 text-sm font-bold text-[#082341] hover:bg-sky-300" onClick={props.onNewStore}><Plus size={16}/> Mağaza Oluştur</button>}
   </div>
  </div>
  <div className="relative mt-6 flex flex-wrap gap-2 border-t border-white/10 pt-4">
   <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-200"><span className="h-2 w-2 rounded-full bg-emerald-400"/> Merkezi veri bağlantısı</span>
   <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs text-slate-200"><ShieldCheck size={13}/> Rol tabanlı erişim</span>
   {props.isSuperAdmin&&<span className="inline-flex items-center gap-1.5 rounded-full bg-sky-400/15 px-3 py-1.5 text-xs font-semibold text-sky-200"><ShieldCheck size={13}/> Süper Yönetici</span>}
  </div>
 </header></>;
}

export function DukkanWorkspaceLayout({selected,onSelect,cashier,showSettings,children,showCategories,onCategories,showOfficial=false}:{showOfficial?:boolean;selected:DukkanSection;onSelect:(section:DukkanSection)=>void;cashier:boolean;showSettings:boolean;children:ReactNode;showCategories?:boolean;onCategories?:()=>void}){
 const reducedMotion=useReducedMotion();
 const [mobileMenu,setMobileMenu]=useState(false);
 const visibleSections=sections.filter(t=>showOfficial||!t.key.startsWith("official-")).filter(t=>!cashier||!["purchases","instruments","banks","reports","stock","products","suppliers"].includes(t.key));
 const selectMobile=(next:DukkanSection)=>{setMobileMenu(false);onSelect(next);};
 const mobileTabs:Array<{label:string;key:DukkanSection;icon:typeof Store;matches:DukkanSection[]}>= [
  {label:"Ana Sayfa",key:"overview",icon:LayoutDashboard,matches:["overview"]},
  {label:"Satış",key:"sales",icon:ReceiptText,matches:["sales","sales-drafts","official-sales","orders"]},
  ...(!cashier?[{label:"Stok",key:"products" as const,icon:Package,matches:["products","stock","official-stock"] as DukkanSection[]}]:[]),
  {label:"Finans",key:"parties",icon:Wallet,matches:["parties","banks","instruments"]}
 ];

 return <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[218px_minmax(0,1fr)]">
  <nav aria-label="Çalışkan Dükkan modülleri" className="hidden gap-1.5 overflow-x-auto rounded-[22px] border border-[#e6edf6] bg-white p-2.5 shadow-sm md:flex lg:sticky lg:top-4 lg:flex-col lg:overflow-visible lg:p-3">
   <div className="hidden px-3 pb-3 pt-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-slate-400 lg:block">ÇALIŞMA ALANI</div>
   {visibleSections.map(item=>{
    const Icon=item.icon;
    if(item.key==="sales"||item.key==="purchases"){
      const draftSection:DukkanSection=item.key==="sales"?"sales-drafts":"purchase-drafts";
      const invoiceOpen=selected===item.key||selected===draftSection;
      return <div key={item.key} className="shrink-0 lg:w-full">
      <button type="button" onClick={()=>onSelect(item.key)} aria-expanded={invoiceOpen} aria-current={selected===item.key?"page":undefined} className={"flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold transition "+(invoiceOpen?"bg-gradient-to-r from-[#123e78] to-[#125a99] text-white shadow-md shadow-blue-900/15":"text-slate-600 hover:bg-slate-100 hover:text-[#123e78]")}>
        <Icon size={17} className="shrink-0"/><span className="flex-1">{item.label}</span><ChevronRight size={14} className={"transition-transform duration-200 "+(invoiceOpen?"rotate-90":"")}/>
      </button>
      <AnimatePresence initial={false}>{invoiceOpen&&<motion.div initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}} transition={{duration:reducedMotion?0:0.22,ease:"easeInOut"}} className="overflow-hidden">
        <div className="ml-3 mt-1 border-l border-[#dce7f4] pl-2">
          <button type="button" onClick={()=>onSelect(draftSection)} aria-current={selected===draftSection?"page":undefined} className={"flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2.5 text-left text-xs font-bold "+(selected===draftSection?"bg-[#e7f2ff] text-[#123e78]":"text-slate-600 hover:bg-slate-100")}><FileText size={15}/> Taslak Siparişler</button>
        </div>
      </motion.div>}</AnimatePresence>
    </div>;
    }
    if(item.key==="stock"&&showOfficial&&!cashier){const active=selected==="stock"||selected==="official-stock";return <div key={item.key} className="shrink-0 lg:w-full"><button type="button" onClick={()=>onSelect("stock")} aria-expanded={active} aria-current={selected==="stock"?"page":undefined} className={"flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold "+(active?"bg-[#123e78] text-white":"text-slate-600 hover:bg-slate-100")}><Boxes size={17}/><span className="flex-1">Stok Hareketleri</span><ChevronRight size={14}/></button>{active&&<div className="ml-3 mt-1 border-l pl-2"><button type="button" onClick={()=>onSelect("official-stock")} aria-current={selected==="official-stock"?"page":undefined} className={"flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-bold "+(selected==="official-stock"?"bg-[#e7f2ff] text-[#123e78]":"text-slate-600 hover:bg-slate-100")}><FileText size={15}/> Resmi Stok Hareketleri</button></div>}</div>;}
    if(item.key==="logistics"){const active=selected==="logistics"||selected==="freight"||selected==="cargo";return <div key={item.key} className="shrink-0 lg:w-full"><button type="button" onClick={()=>onSelect("logistics")} aria-expanded={active} className={"flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold "+(active?"bg-gradient-to-r from-[#123e78] to-[#125a99] text-white shadow-md":"text-slate-600 hover:bg-slate-100")}><Truck size={17}/><span className="flex-1">Lojistik</span>{active?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</button>{active&&<div className="ml-3 mt-1 border-l border-[#dce7f4] pl-2"><button type="button" onClick={()=>onSelect("freight")} aria-current={selected==="freight"?"page":undefined} className={"flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-bold "+(selected==="freight"?"bg-[#e7f2ff] text-[#123e78]":"text-slate-600 hover:bg-slate-100")}><Building2 size={15}/> Ambar</button><button type="button" onClick={()=>onSelect("cargo")} aria-current={selected==="cargo"?"page":undefined} className={"flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-bold "+(selected==="cargo"?"bg-[#e7f2ff] text-[#123e78]":"text-slate-600 hover:bg-slate-100")}><Package size={15}/> Kargo</button></div>}</div>;}
    if(item.key==="products"&&onCategories)return <div key={item.key} className="shrink-0 lg:w-full">
      <button type="button" onClick={()=>onSelect("products")} aria-expanded={selected==="products"} aria-current={selected==="products"&&!showCategories?"page":undefined} className={"flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold transition "+(selected==="products"?"bg-gradient-to-r from-[#123e78] to-[#125a99] text-white shadow-md shadow-blue-900/15":"text-slate-600 hover:bg-slate-100 hover:text-[#123e78]")}>
        <Package size={17} className="shrink-0"/><span className="flex-1">Ürünler</span>{selected==="products"?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
      </button>
      {selected==="products"&&<div className="ml-3 mt-1 border-l border-[#dce7f4] pl-2">
        <button type="button" onClick={onCategories} aria-current={showCategories?"page":undefined} className={"flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2.5 text-left text-xs font-bold "+(showCategories?"bg-[#e7f2ff] text-[#123e78]":"text-slate-600 hover:bg-slate-100")}>
          <FolderTree size={15}/> Kategoriler
        </button>
      </div>}
    </div>;
    return <button key={item.key} onClick={()=>onSelect(item.key)} aria-current={selected===item.key?"page":undefined}
      className={"flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold transition lg:w-full "+
        (selected===item.key?"bg-gradient-to-r from-[#123e78] to-[#125a99] text-white shadow-md shadow-blue-900/15":"text-slate-600 hover:bg-slate-100 hover:text-[#123e78]")}>
     <Icon size={17} className="shrink-0"/><span className="flex-1">{item.label}</span>{selected===item.key&&<ChevronRight size={14} className="hidden text-sky-200 lg:block"/>}
    </button>;
   })}
   {showSettings&&<div className="mt-2 border-t border-slate-100 pt-2 lg:mt-4 lg:pt-3">
     <button onClick={()=>onSelect("settings")} aria-current={selected==="settings"?"page":undefined}
      className={"flex w-full shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold transition "+
       (selected==="settings"?"bg-gradient-to-r from-[#123e78] to-[#125a99] text-white shadow-md shadow-blue-900/15":"text-slate-600 hover:bg-slate-100 hover:text-[#123e78]")}>
      <Settings2 size={17} className="shrink-0"/><span className="flex-1">Ayarlar</span>
      {selected==="settings"&&<ChevronRight size={14} className="hidden text-sky-200 lg:block"/>}
     </button>
    </div>}
    <div className="mt-3 hidden rounded-xl bg-sky-50 p-3 lg:block"><span className="flex items-center gap-2 text-xs font-bold text-[#184b86]"><LockKeyhole size={14}/> Güvenli kayıtlar</span><p className="mt-1 text-[11px] leading-5 text-slate-500">Tüm işlemler mağaza yetkileriyle korunur.</p></div>
  </nav>
  <main className="min-w-0">{children}</main>
  {mobileMenu&&<button type="button" aria-label="Modül menüsünü kapat" className="fixed inset-0 z-30 bg-slate-950/25 md:hidden" onClick={()=>setMobileMenu(false)}/>}
  <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#dce5f1] bg-white/95 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))] shadow-[0_-6px_22px_rgba(16,42,74,0.07)] backdrop-blur-md md:hidden">
   {mobileMenu&&<section role="region" aria-label="Tüm Dükkan modülleri" className="absolute inset-x-2 bottom-full mb-2 max-h-[60dvh] overflow-y-auto rounded-2xl border border-[#dce5f1] bg-white p-2 shadow-xl">
    <div className="flex items-center justify-between px-3 py-2"><strong className="text-sm text-[#102a4a]">Tüm Modüller</strong><button type="button" onClick={()=>setMobileMenu(false)} className="rounded-lg px-3 py-2 text-xs font-bold text-slate-600">Kapat</button></div>
    {visibleSections.map(item=><div key={item.key}>
      <button type="button" onClick={()=>selectMobile(item.key)} aria-current={selected===item.key?"page":undefined} className={"flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold "+(selected===item.key?"bg-[#e6f1ff] text-[#125a99]":"text-slate-700 hover:bg-slate-50")}><item.icon size={18} className="shrink-0 text-[#145595]"/><span className="min-w-0 flex-1">{item.label}</span><ChevronRight size={15}/></button>
      {(item.key==="sales"||item.key==="purchases")&&<button type="button" onClick={()=>selectMobile(item.key==="sales"?"sales-drafts":"purchase-drafts")} className="ml-7 flex min-h-10 items-center gap-2 px-3 text-left text-xs font-semibold text-slate-600"><FileText size={15}/> Taslak {item.key==="sales"?"Satış":"Alış"} Siparişleri</button>}
      {item.key==="products"&&onCategories&&<button type="button" onClick={()=>{setMobileMenu(false);onCategories();}} className="ml-7 flex min-h-10 items-center gap-2 px-3 text-left text-xs font-semibold text-slate-600"><FolderTree size={15}/> Kategoriler</button>}
      {item.key==="stock"&&showOfficial&&!cashier&&<button type="button" onClick={()=>selectMobile("official-stock")} className="ml-7 flex min-h-10 items-center gap-2 px-3 text-left text-xs font-semibold text-slate-600"><FileText size={15}/> Resmi Stok Hareketleri</button>}
      {item.key==="logistics"&&<div className="ml-7 flex flex-wrap gap-2"><button type="button" onClick={()=>selectMobile("freight")} className="min-h-10 px-3 text-xs font-semibold text-slate-600">Ambar</button><button type="button" onClick={()=>selectMobile("cargo")} className="min-h-10 px-3 text-xs font-semibold text-slate-600">Kargo</button></div>}
    </div>)}
    {showSettings&&<button type="button" onClick={()=>selectMobile("settings")} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold text-slate-700"><Settings2 size={18} className="text-[#145595]"/> Ayarlar</button>}
   </section>}
   <nav aria-label="Dükkan mobil gezinme" className="flex items-stretch">
    {mobileTabs.map(item=>{const active=!mobileMenu&&item.matches.includes(selected);return <button type="button" key={item.key} onClick={()=>selectMobile(item.key)} aria-current={active?"page":undefined} className={"flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[10px] font-semibold "+(active?"bg-[#eaf3ff] text-[#075baa]":"text-slate-600")}><item.icon size={21}/><span className="whitespace-nowrap">{item.label}</span></button>;})}
    <button type="button" aria-expanded={mobileMenu} onClick={()=>setMobileMenu(v=>!v)} className={"flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold "+(mobileMenu||!mobileTabs.some(t=>t.matches.includes(selected))?"bg-[#eaf3ff] text-[#075baa]":"text-slate-600")}><LayoutDashboard size={21}/><span>Menü</span></button>
   </nav>
  </div>
 </div>;
}
