import {lazy,Suspense,useMemo,useRef,useState} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {Search,ChevronDown,Check,Package,Users,X,ImageOff,ChevronLeft,ChevronRight,History,Plus,Pencil} from "lucide-react";

import {DukkanPartyProductHistory} from "./dukkan-party-product-history";

const ProductCreate=lazy(()=>import("@/pages/dukkan").then(module=>({default:module.DukkanWorkspace})));

const ProductEdit=lazy(()=>import("@/pages/dukkan-product-edit").then(module=>({default:module.DukkanProductEditor})));

type Entry=Record<string,any>;
type Props={kind:"product"|"party";items:Entry[];value:string;onChange:(value:string)=>void;disabled?:boolean;className?:string;priceKind?:"sale"|"purchase";storeId?:string;partyId?:string;onRefreshProducts?:()=>Promise<void>;onSelectMany?:(ids:string[])=>void;maxSelection?:number};
const PAGE_SIZE=40;
const tr=(v:unknown)=>String(v??"").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu,"").replace(/ı/g,"i");
const txt=(v:unknown)=>String(v??"");
const money=(v:unknown)=>Number(v||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const matches=(item:Entry,words:string[],kind:Props["kind"])=>{
  const fields=kind==="product"?[item.name,item.sku,item.barcode,item.brand,item.category]:[item.name,item.account_code,item.source_cari_no,item.phone,item.city];
  const hay=tr(fields.join(" "));
  return words.every(word=>hay.includes(word));
};

function Thumbnail({item,storeId,compact=false}:{item:Entry;storeId?:string;compact?:boolean}){
  const fallback=storeId&&/^\d+$/.test(txt(item.id))?"/api/dukkan/stores/"+encodeURIComponent(storeId)+"/products/"+encodeURIComponent(txt(item.id))+"/image":"";
  const primary=typeof item.image_url==="string"?item.image_url:"";
  const [attempt,setAttempt]=useState(0);
  const sources=[...new Set([primary,fallback].filter(Boolean))];
  const src=sources[attempt]||"";
  return <span className={"grid shrink-0 place-items-center overflow-hidden border border-slate-200 bg-white "+(compact?"h-11 w-11 rounded-lg":"h-16 w-16 rounded-xl")}>
    {src?<img src={src} alt={txt(item.name)} loading="lazy" decoding="async" className="h-full w-full object-contain" onError={()=>setAttempt(n=>n+1)}/>:<ImageOff size={compact?17:22} className="text-slate-300" aria-label="Görsel yok"/>}
  </span>;
}

export function DukkanInvoicePicker({kind,items,value,onChange,disabled,className="",priceKind,storeId,partyId,onRefreshProducts,onSelectMany,maxSelection=200}:Props){
  const product=kind==="product",title=product?"Ürün Seç":"Cari Hesap Seç";
  const [open,setOpen]=useState(false),[query,setQuery]=useState(""),[page,setPage]=useState(0);
  const multi=product&&Boolean(onSelectMany);
  const [selectedIds,setSelectedIds]=useState<string[]>([]);
  const limit=Math.max(1,Math.min(200,maxSelection));
  const availableIds=useMemo(()=>new Set(items.map(item=>txt(item.id))),[items]);
  const validIds=selectedIds.filter(id=>availableIds.has(id));
  const [history,setHistory]=useState<Entry|null>(null);
  const [creating,setCreating]=useState(false),[refreshing,setRefreshing]=useState(false);
  const [editingProduct,setEditingProduct]=useState<string|null>(null);
  const editorOpen=creating||editingProduct!==null;
  const [refreshError,setRefreshError]=useState(""),[createdNotice,setCreatedNotice]=useState("");
  const refreshProducts=async()=>{if(!onRefreshProducts)return;setRefreshing(true);setRefreshError("");try{await onRefreshProducts();}catch(e){setRefreshError("Ürün kaydedildi ancak liste yenilenemedi: "+(e instanceof Error?e.message:"Tekrar deneyin."));}finally{setRefreshing(false);}};
  const productCreated=(name:string)=>{setCreating(false);setQuery(name);setPage(0);setCreatedNotice(name?name+" kaydedildi. Ürünü listeden seçebilirsiniz.":"Ürün kayıtları tamamlandı. Listeden seçim yapabilirsiniz.");void refreshProducts();};
  const productEdited=(name:string)=>{setEditingProduct(null);setQuery(name);setPage(0);setCreatedNotice("Ürün güncellendi. Fatura kalemindeki fiyatı ayrıca kontrol edin.");void refreshProducts();};
  const cancelProductEdit=(changed:boolean)=>{setEditingProduct(null);if(changed)void refreshProducts();};
  const searchRef=useRef<HTMLInputElement>(null);
  const listRef=useRef<HTMLDivElement>(null);
  const pendingProductJump=useRef<string|null>(null);
  const showHistory=product&&Boolean(priceKind)&&Boolean(storeId);
  const [directHistory,setDirectHistory]=useState(false);
  const selected=items.find(item=>txt(item.id)===value);
  const sortedItems=useMemo(()=>[...items].sort((a,b)=>txt(a.name).localeCompare(txt(b.name),"tr")),[items]);
  const filtered=useMemo(()=>{
    const words=tr(query).trim().split(/\s+/).filter(Boolean);
    return words.length?sortedItems.filter(item=>matches(item,words,kind)):sortedItems;
  },[sortedItems,query,kind]);
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)),activePage=Math.min(page,pages-1);
  const visible=filtered.slice(activePage*PAGE_SIZE,(activePage+1)*PAGE_SIZE);
  const changeOpen=(next:boolean)=>{
    if(!next&&(editorOpen||refreshing))return;
    setHistory(null);setDirectHistory(false);
    if(next){
      // Reopening an existing invoice line must show its product, not page one.
      // Keep the entire catalog available for replacing the selected item.
      const targetIndex=product&&value?sortedItems.findIndex(item=>txt(item.id)===value):-1;
      pendingProductJump.current=targetIndex>=0?value:null;
      setQuery("");setPage(targetIndex>=0?Math.floor(targetIndex/PAGE_SIZE):0);setCreating(false);setEditingProduct(null);setCreatedNotice("");setRefreshError("");
      setSelectedIds(multi&&value&&availableIds.has(value)?[value]:[]);
    }else {pendingProductJump.current=null;setSelectedIds([]);}
    setOpen(next);
  };
  const changePage=(next:number)=>{pendingProductJump.current=null;setPage(next);if(listRef.current)listRef.current.scrollTop=0;};
  const revealSelectedProduct=(node:HTMLDivElement|null,id:string)=>{
    if(!node||pendingProductJump.current!==id)return;
    // Radix portals mount after the parent render; wait until the row is laid out.
    requestAnimationFrame(()=>{
      if(!node.isConnected||pendingProductJump.current!==id)return;
      const list=listRef.current;
      if(!list||!list.contains(node))return;
      list.scrollTop+=node.getBoundingClientRect().top-list.getBoundingClientRect().top-(list.clientHeight-node.offsetHeight)/2;
      pendingProductJump.current=null;
    });
  };
  const choose=(item:Entry)=>{
    if(disabled||editorOpen||refreshing||refreshError)return;
    const id=txt(item.id);
    if(multi){
      setSelectedIds(previous=>{
        const current=previous.filter(v=>availableIds.has(v));
        return current.includes(id)?current.filter(v=>v!==id):current.length<limit?[...current,id]:current;
      });
      return;
    }
    onChange(id);setOpen(false);
  };
  const commitSelection=()=>{
    if(!onSelectMany||disabled||editorOpen||refreshing||refreshError||!validIds.length||validIds.length>limit)return;
    onSelectMany(validIds);setSelectedIds([]);setOpen(false);
  };
  return <><Dialog.Root open={open} onOpenChange={changeOpen}>
    <Dialog.Trigger asChild><button type="button" disabled={disabled} aria-label={title} className={"flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#dbe5f0] bg-white text-left text-sm text-[#142b4e] outline-none transition hover:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-50 "+(product&&selected?"px-2 py-1.5 ":"px-3.5 py-3 ")+className}>
      {product&&selected?<>
        <Thumbnail compact key={txt(storeId)+":"+txt(selected.id)+":"+txt(selected.image_url)} item={selected} storeId={storeId}/>
        <span className="min-w-0 flex-1" title={txt(selected.name)+(selected.sku?" · "+selected.sku:"")}>
          <span className="block break-words text-xs font-semibold leading-snug">{txt(selected.name)}</span>
          {selected.sku&&<span className="mt-0.5 block truncate text-[11px] text-slate-500">{txt(selected.sku)}</span>}
        </span>
      </>:<span className="min-w-0 flex-1 truncate">{selected?txt(selected.name):value?"Seçili kayıt #"+value:title}{!product&&selected?.is_b2b_customer===true&&<span className="ml-2 inline-flex rounded-md bg-yellow-200 px-2 py-0.5 text-[10px] font-bold text-yellow-950">B2B müşterisi</span>}</span>}
      <ChevronDown size={16} className="shrink-0 text-slate-500"/>
    </button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[100] bg-[#081b32]/55 backdrop-blur-sm"/>
      <Dialog.Content onEscapeKeyDown={e=>{if(editorOpen||refreshing)e.preventDefault();}} onPointerDownOutside={e=>{if(editorOpen||refreshing)e.preventDefault();}} onInteractOutside={e=>{if(editorOpen||refreshing)e.preventDefault();}} onOpenAutoFocus={e=>{e.preventDefault();searchRef.current?.focus({preventScroll:true});}} onKeyDown={e=>{if(e.key==="Enter"&&e.target===searchRef.current){e.preventDefault();e.stopPropagation();if(filtered.length===1)choose(filtered[0]);}}}
        className="fixed left-1/2 top-1/2 z-[101] flex max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-[950px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[22px] border border-[#dce7f4] bg-white text-[#142b4e] shadow-2xl outline-none">
        <div className="flex shrink-0 items-center justify-between gap-3 bg-[#122a51] px-4 py-4 text-white sm:px-6">
          <div className="flex min-w-0 items-center gap-3">{product?<Package size={23}/>:<Users size={23}/>}<div><Dialog.Title className="text-lg font-black">{editingProduct?"Ürün Düzenle":creating?"Yeni Ürün Ekle":history?"Ürün Hareketleri":title}</Dialog.Title><Dialog.Description className="mt-1 text-xs text-slate-200">{editorOpen?"Fatura taslağınız korunur.":multi?"Ürünlere bir kez tıklayarak seçin, ardından topluca faturaya ekleyin.":product?"Stok listesinden fatura kalemi seçin.":"Mevcut cari hesaplardan seçim yapın."}</Dialog.Description></div></div>
          {!editorOpen&&<Dialog.Close asChild><button type="button" disabled={refreshing} aria-label="Pencereyi kapat" className="rounded-lg bg-white/10 p-2 hover:bg-white/20"><X size={20}/></button></Dialog.Close>}
        </div>
        {editingProduct&&storeId?<div className="min-h-0 flex-1 overflow-y-auto" onSubmit={e=>e.stopPropagation()}><Suspense fallback={<p className="p-6 text-sm">Ürün bilgileri yükleniyor...</p>}><ProductEdit key={storeId+":"+editingProduct} id={editingProduct} embedded={{storeId,onSaved:productEdited,onCancel:cancelProductEdit}}/></Suspense></div>:creating&&storeId?<div className="min-h-0 flex-1 overflow-y-auto" onSubmit={e=>e.stopPropagation()}><Suspense fallback={<p className="p-6 text-sm">Ürün formu yükleniyor...</p>}><ProductCreate embeddedProductCreate={{storeId,onCreated:productCreated,onCancel:()=>setCreating(false)}}/></Suspense></div>:history&&storeId&&partyId?<DukkanPartyProductHistory key={storeId+":"+partyId+":"+txt(history.id)} storeId={storeId} partyId={partyId} product={history} allMovements backLabel={directHistory?"Faturaya dön":"Ürün listesine dön"} onBack={()=>{if(directHistory)changeOpen(false);else setHistory(null);}}/>:<>
        <div className="shrink-0 border-b border-slate-200 bg-[#f3f8ff] p-4">
          <div className="flex items-center gap-2"><div className="relative min-w-0 flex-1"><Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"/>
            <input ref={searchRef} type="search" autoComplete="off" aria-label={product?"Ürün ara":"Cari hesap ara"} value={query} onChange={e=>{setQuery(e.target.value);changePage(0);}} placeholder={product?"Ürün adı, stok kodu, barkod, marka...":"Firma adı, hesap kodu, cari no, telefon..."} className="w-full rounded-xl border border-[#dbe5f0] bg-white py-3 pl-10 pr-3 text-sm outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"/>
          </div>
          {product&&storeId&&onRefreshProducts&&<button type="button" disabled={disabled||refreshing} onClick={()=>{setCreating(true);setCreatedNotice("");setRefreshError("");}} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#122a51] px-3 py-3 text-xs font-bold text-white hover:bg-[#224d8b] disabled:opacity-50 sm:text-sm"><Plus size={17}/> Ürün Ekle</button>}
          </div>
          {createdNotice&&<p role="status" className="mt-2 text-xs font-semibold text-emerald-700">{createdNotice}</p>}
          {refreshError&&<div role="alert" className="mt-2 text-xs text-red-700">{refreshError} <button type="button" className="font-bold underline" onClick={()=>void refreshProducts()}>Listeyi yenile</button></div>}
          {refreshing&&<p role="status" className="mt-2 text-xs text-slate-600">Ürün listesi yenileniyor...</p>}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <p aria-live="polite" className="text-slate-500">{filtered.length.toLocaleString("tr-TR")} kayıt bulundu</p>
            {multi&&<div className="flex items-center gap-3"><span role="status" className="font-bold text-[#174777]">{validIds.length} ürün seçildi</span><button type="button" disabled={!selectedIds.length||refreshing} onClick={()=>setSelectedIds([])} className="font-semibold text-slate-600 underline disabled:opacity-40">Seçimi temizle</button></div>}
          </div>
          {multi&&validIds.length>=limit&&<p role="status" className="mt-2 text-xs text-amber-700">Fatura en fazla 200 satır içerebilir. Seçim sınırına ulaştınız.</p>}
        </div>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          {visible.length? <div className="space-y-2">{visible.map(item=>{
            const active=multi?validIds.includes(txt(item.id)):txt(item.id)===value;
            return <div key={txt(item.id)} ref={node=>revealSelectedProduct(node,txt(item.id))} className={"flex flex-wrap items-center gap-2 rounded-xl border p-3 transition sm:flex-nowrap "+(active?"border-sky-400 bg-sky-50":"border-slate-200 bg-white hover:border-sky-300")}>
              <button type="button" onClick={()=>choose(item)} disabled={disabled||refreshing||Boolean(refreshError)||(multi&&!active&&validIds.length>=limit)} aria-pressed={active} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-sky-500">
              {multi&&<span aria-hidden="true" className={"grid h-5 w-5 shrink-0 place-items-center rounded border "+(active?"border-[#123d70] bg-[#123d70] text-white":"border-slate-300 bg-white")}>{active&&<Check size={14}/>}</span>}
              {product?<Thumbnail key={txt(storeId)+":"+txt(item.id)+":"+txt(item.image_url)} item={item} storeId={storeId}/>:<span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#e9f3ff] text-[#145595]"><Users size={20}/></span>}
              <span className="min-w-0 flex-1"><strong className="block break-words text-sm">{item.name||"İsimsiz kayıt"}</strong><span className="mt-1 block break-words text-xs text-slate-500">{(product?[item.sku&&"Stok kodu: "+item.sku,item.barcode&&"Barkod: "+item.barcode,item.brand]:[item.account_code&&"Hesap kodu: "+item.account_code,item.source_cari_no&&"Cari no: "+item.source_cari_no,item.city,item.phone]).filter(Boolean).join(" · ")}</span>
                {product&&<span className="mt-1 block text-xs text-slate-600">Stok: {Number(item.stock||0).toLocaleString("tr-TR")} {item.unit||"adet"}{priceKind&&<span className="ml-3 font-semibold">{priceKind==="purchase"?"Alış":"Satış"}: {money(priceKind==="purchase"?item.purchase_price:item.sale_price)}</span>}</span>}
              </span>
              <span className={"flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold "+(active?"bg-[#123d70] text-white":"bg-slate-100 text-[#174777]")}>{active?<><Check size={14}/>Seçili</>:"Seç"}</span>
              </button>
              {product&&storeId&&onRefreshProducts&&/^\d+$/.test(txt(item.id))&&<button type="button" disabled={disabled||refreshing||Boolean(refreshError)} aria-label={txt(item.name)+" düzenle"} onClick={()=>{setEditingProduct(txt(item.id));setCreatedNotice("");}} className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-[#174777] hover:bg-sky-50 disabled:opacity-50"><Pencil size={15}/>Düzenle</button>}
              {showHistory&&<button type="button" onClick={()=>setHistory(item)} disabled={!partyId} title={partyId?"Bu cariye ait geçmiş ürün işlemlerini göster":"Önce cari hesap seçin"} className="flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-xs font-bold text-[#174777] hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"><History size={15}/>Ürün Hareketleri</button>}
            </div>;
          })}</div>:<p className="py-14 text-center text-sm text-slate-500">Eşleşen {product?"ürün":"cari hesap"} bulunamadı.</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs">
          <span>Sayfa {activePage+1} / {pages}</span><div className="flex items-center gap-2">
            <button type="button" aria-label="Önceki sayfa" disabled={activePage===0} onClick={()=>changePage(activePage-1)} className="rounded-lg border bg-white p-2 disabled:opacity-40"><ChevronLeft size={17}/></button>
            <button type="button" aria-label="Sonraki sayfa" disabled={activePage+1>=pages} onClick={()=>changePage(activePage+1)} className="rounded-lg border bg-white p-2 disabled:opacity-40"><ChevronRight size={17}/></button>
            <Dialog.Close asChild><button type="button" className="rounded-lg border bg-white px-4 py-2 font-semibold">Vazgeç</button></Dialog.Close>
            {multi&&<button type="button" disabled={disabled||refreshing||Boolean(refreshError)||!validIds.length||validIds.length>limit} onClick={commitSelection} className="inline-flex items-center gap-1.5 rounded-lg bg-[#122a51] px-4 py-2 font-bold text-white hover:bg-[#224d8b] disabled:opacity-40"><Plus size={16}/> {validIds.length} Ürünü Faturaya Ekle</button>}
          </div>
        </div>
        </>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
  {showHistory&&selected&&<div className="mt-1 flex flex-wrap items-center justify-between gap-1">
    <span className="text-[11px] font-medium text-slate-500">{Number(selected.units_per_box)>0?"1 koli = "+Number(selected.units_per_box).toLocaleString("tr-TR")+" "+String(selected.unit||"adet").toLocaleLowerCase("tr-TR"):"Koli içi bilgisi yok"}</span>
    <button type="button" disabled={disabled||!partyId} title={partyId?"Seçili cari ile bu ürünün geçmiş işlemleri":"Önce cari hesap seçin"} onClick={()=>{setDirectHistory(true);setHistory(selected);setOpen(true);}} className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-bold text-[#174777] hover:bg-sky-100 disabled:opacity-40"><History size={13}/> Ürün Hareketleri</button>
  </div>}
  </>;
}
