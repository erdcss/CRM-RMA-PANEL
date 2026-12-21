import {shippingCostFormPayload,shippingCostNote} from "@shared/dukkan-shipping-cost";
import {DukkanMoneyInput} from "@/components/dukkan-money-input";
import {exportDukkanInvoicePdf,renderDukkanInvoicePdf,showDukkanInvoicePrint} from "@/lib/dukkan-invoice-pdf";
import "@/styles/dukkan-invoice-lines.css";
import {backOr} from "@/lib/navigation-history";
import {invoiceStockWarnings} from "@/lib/dukkan-invoice-stock-warnings";
import {DukkanInvoiceStockWarning} from "@/components/dukkan-invoice-stock-warning";
import {useCallback,useEffect,useMemo,useState,type FormEvent} from "react";
import {useLocation} from "wouter";
import {DukkanInvoicePicker} from "@/components/dukkan-invoice-picker";
import {DukkanShippingType,DukkanShippingLabelDialog} from "@/components/dukkan-shipping";
import {ArrowLeft,CheckCircle2,Copy,Download,FileText,Pencil,Plus,Save,Trash2,AlertTriangle} from "lucide-react";

type Entry=Record<string,any>;
type DocumentData={invoice:Entry;lines:Entry[];importedArchive?:boolean;disclaimer?:string;officialInvoice?:false};
type InvoiceLine={
  productId:string;productName:string;quantity:string;unitPrice:string;
  taxRate:string;unit:string;lineTotal:string;
};
type Mode="view"|"edit"|"copy"|"delete";
const blank=():InvoiceLine=>({productId:"",productName:"",quantity:"1",unitPrice:"0",taxRate:"20",unit:"adet",lineTotal:"0"});
const money=(value:unknown)=>Number(value||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const field="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const btn="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50";
const primary="inline-flex items-center justify-center gap-2 rounded-xl bg-[#122a51] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#254b83] disabled:opacity-50";
async function api(path:string,init?:RequestInit){
  const response=await fetch(path,{credentials:"include",cache:"no-store",...init,
    headers:{"Content-Type":"application/json",...(init?.headers||{})}});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(result.error||"Fatura işlemi tamamlanamadı.");
  return result;
}
const str=(value:unknown)=>String(value??"");
const number=(value:string)=>Number(value||0);
const normalizeInvoiceQuantity=(value:unknown)=>{
  const raw=String(value??"").trim();
  if(!raw)return "";
  const n=Number(raw);
  return Number.isFinite(n)?String(n):raw;
};
const validMode=(raw:string|null):Mode=>raw==="edit"||raw==="copy"||raw==="delete"?raw:"view";

/** Deep-linked sales invoice view/editor for posted and imported statement records. */
export default function DukkanSalesInvoiceEdit({id}:{id:string}){
  const [,navigate]=useLocation();
  const params=new URLSearchParams(window.location.search);
  const storeId=params.get("storeId")||"";
  const archived=/^archive-[1-9]\d*$/.test(id);
  const numericId=archived?id.slice(8):id;
  const [mode,setMode]=useState<Mode>(()=>validMode(params.get("mode")));
  const [details,setDetails]=useState<DocumentData|null>(null);
  const [products,setProducts]=useState<Entry[]>([]);
  const [parties,setParties]=useState<Entry[]>([]);
  const [role,setRole]=useState("");
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [partyId,setPartyId]=useState("");
  const [date,setDate]=useState("");
  const [time,setTime]=useState("");
  const [shippingType,setShippingType]=useState("");
  const [shippingCarrierName,setShippingCarrierName]=useState("");
  const [shippingCostPayer,setShippingCostPayer]=useState("");
  const [shippingCostAmount,setShippingCostAmount]=useState("");
  const [packageCount,setPackageCount]=useState("");
  const [freightCompanyId,setFreightCompanyId]=useState("");
  const [shippingLabel,setShippingLabel]=useState<"label"|"freight"|null>(null);
  const [amount,setAmount]=useState("");
  const [description,setDescription]=useState("");
  const [lines,setLines]=useState<InvoiceLine[]>([]);
  const [stockCodeMappings,setStockCodeMappings]=useState<Record<string,string>>({});
  const [taxReviewed,setTaxReviewed]=useState(false);
  const base="/api/dukkan/stores/"+encodeURIComponent(storeId);
  const canWrite=role!==""&&role!=="viewer";
  const canEdit=["owner","manager","accountant"].includes(role);
  const purchaseDocument=String(details?.invoice.kind||"").startsWith("purchase");
  const purchaseContext=purchaseDocument||(!details&&params.get("from")==="purchases");
  const canCopy=canWrite&&!purchaseDocument;
  const canDelete=canEdit;
  const archivePath=base+"/invoices/archived/"+encodeURIComponent(numericId);
  const standardPath=base+"/invoices/"+encodeURIComponent(numericId);
  const pdfPath=(archived?archivePath:standardPath)+"/pdf-data";
  const sourceCariId=params.get("cariId")||"";
  const sourceCariFrom=params.get("cariFrom")==="suppliers"?"suppliers":"parties";
  const cariBack=/^[1-9][0-9]*$/.test(sourceCariId)?"/dukkan/cariler/"+encodeURIComponent(sourceCariId)+"?"+new URLSearchParams({storeId,from:sourceCariFrom}).toString():null;
  const back=()=>backOr(()=>navigate(cariBack||"/dukkan?tab="+(purchaseContext?"purchases":"sales")+"&storeId="+encodeURIComponent(storeId),{replace:true}));
  const urlFor=(value:Mode)=>"/dukkan/faturalar/"+encodeURIComponent(id)+"?storeId="+encodeURIComponent(storeId)+"&mode="+value+"&from="+(purchaseContext?"purchases":"sales")+(cariBack?"&cariId="+encodeURIComponent(sourceCariId)+"&cariFrom="+sourceCariFrom:"");
  const switchMode=(value:Mode)=>{
    setMode(value);setError("");setNotice("");setTaxReviewed(false);
    if(details)fromDoc(details,products,value);
    navigate(urlFor(value),{replace:true});
  };
  const fromDoc=useCallback((doc:DocumentData,productRows:Entry[],target:Mode)=>{
    const inv=doc.invoice;
    setPartyId(str(inv.party_id));
    setShippingType(str(inv.shipping_type));setPackageCount(target==="copy"?"":str(inv.package_count));setFreightCompanyId(str(inv.freight_company_id));setShippingCarrierName(str(inv.shipping_carrier_name));setShippingCostPayer(target==="copy"?"":str(inv.shipping_cost_payer));setShippingCostAmount(target==="copy"?"":str(inv.shipping_cost_amount));
    const now=new Date();
    const localToday=[now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
    setDate(target==="copy"?localToday:str(inv.issued_at).slice(0,10));
    setTime(str(inv.issued_time).slice(0,5));
    setAmount(str(inv.grand_total));
    setDescription(str(inv.source_description||""));
    setTaxReviewed(false);
    const normalized=(v:unknown)=>str(v).trim().toLocaleLowerCase("tr-TR");
    setStockCodeMappings(Object.fromEntries(doc.lines.map(row=>[str(row.id),str(row.product_id||"")])));
    const converted=doc.lines.map(row=>{
      const prod=doc.importedArchive?productRows.filter(p=>normalized(p.name)===normalized(row.product_name)):productRows.filter(p=>str(p.id)===str(row.product_id));
      const productId=doc.importedArchive&&row.product_id?str(row.product_id):prod.length===1?str(prod[0].id):"";
      return {
        productId,productName:str(row.product_name),quantity:normalizeInvoiceQuantity(row.quantity),
        unitPrice:str(row.unit_price),taxRate:doc.importedArchive?"0":str(row.tax_rate??20),
        unit:str(row.unit||"adet"),lineTotal:str(row.line_total)
      };
    });
    setLines(converted.length?converted:doc.importedArchive&&target==="edit"?[]:[blank()]);
  },[]);
  const load=useCallback(async(target:Mode=validMode(params.get("mode")))=>{
    if(!storeId||!/^\d+$/.test(numericId)){setError("Geçerli mağaza ve fatura numarası gerekli.");setLoading(false);return;}
    setLoading(true);setError("");
    try{
      const [doc,productRows,partyRows,stores]=await Promise.all([
        api(pdfPath),api(base+"/data/products?includeArchived=1"),api(base+"/data/parties"),api("/api/dukkan/stores")
      ]);
      const store=Array.isArray(stores)?stores.find((s:Entry)=>str(s.id)===storeId):null;
      if(!store)throw Error("Bu mağazaya erişim izniniz bulunmuyor.");
      setRole(str(store.role));setDetails(doc);
      setProducts(Array.isArray(productRows)?productRows:[]);
      setParties(Array.isArray(partyRows)?partyRows:[]);
      fromDoc(doc,Array.isArray(productRows)?productRows:[],target);
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  },[storeId,numericId,pdfPath,base,fromDoc]);
  useEffect(()=>{void load();},[load]);
  const current=details?.invoice||{};
  const readOnly=mode==="view"||mode==="delete";
  const isArchiveEdit=archived&&mode==="edit";
  const stockWarnings=!isArchiveEdit&&String(current.kind)==="sale"?invoiceStockWarnings(lines,products,mode==="edit"&&!archived?(details?.lines||[]):[]):new Map();
  const itemTotal=(line:InvoiceLine)=>{const round=(v:number)=>Math.round((v+Number.EPSILON)*100)/100;const net=round(Number(line.quantity||0)*round(Number(line.unitPrice||0)));return round(net+round(net*Number(line.taxRate||0)/100));};
  const total=useMemo(()=>lines.reduce((sum,l)=>sum+itemTotal(l),0),[lines]);
  const wholePieceQuantity=(l:InvoiceLine)=>{
    const unit=String(products.find(p=>str(p.id)===l.productId)?.unit||l.unit||"adet").trim().toLocaleUpperCase("tr-TR");
    return unit==="ADET"&&(!l.quantity||Number.isInteger(Number(l.quantity)));
  };
  const quantityTotals=lines.reduce<Record<string,number>>((acc,l)=>{
    const p=products.find(p=>str(p.id)===l.productId);
    if(p||l.productName.trim()){const unit=String(p?.unit||l.unit||"adet").toLocaleUpperCase("tr-TR");const q=Number(l.quantity);if(Number.isFinite(q)&&q>0)acc[unit]=(acc[unit]||0)+q;}
    return acc;
  },{});
  const quantityLabel=Object.entries(quantityTotals).map(([unit,q])=>q.toLocaleString("tr-TR",{maximumFractionDigits:3})+" "+unit).join(" · ")||"0 ADET";
  const refreshInvoiceProducts=async()=>{const result=await api(base+"/data/products?includeArchived=1");if(!Array.isArray(result))throw Error("Ürün listesi yenilenemedi.");setProducts(result);};
  const changeLine=(index:number,key:keyof InvoiceLine,value:string)=>{
    setLines(rows=>rows.map((row,i)=>{
      if(i!==index)return row;
      const changed={...row,[key]:value};
      if(key==="productId"){
        const product=products.find(p=>str(p.id)===value);
        if(product){
          changed.productName=str(product.name);
          changed.unit=str(product.unit||"adet");
          if(mode==="copy")changed.unitPrice=str(product.sale_price||0);
        }
      }
      if(isArchiveEdit&&key==="productName")changed.productId="";
      if(isArchiveEdit&&(key==="quantity"||key==="unitPrice")){
        changed.lineTotal=(Math.round(number(changed.quantity)*number(changed.unitPrice)*100)/100).toFixed(2);
      }
      return changed;
    }));
  };
  const applyInvoiceProductSelection=(index:number,ids:string[])=>{
    const selected=[...new Set(ids)].map(id=>products.find(p=>str(p.id)===id));
    if(!selected.length||selected.some(p=>!p))return;
    setLines(old=>{
      if(!old[index]||old.length-1+selected.length>200)return old;
      const replacements=selected.map((item,n)=>{
        const p=item!;
        const productId=str(p.id);
        if(n===0&&old[index].productId===productId)return old[index];
        return {...(n===0?old[index]:blank()),productId,productName:str(p.name),unit:str(p.unit||"adet"),
          unitPrice:str(purchaseDocument?p.purchase_price||0:p.sale_price||0)};
      });
      return [...old.slice(0,index),...replacements,...old.slice(index+1)];
    });
  };
  const submit=async(event:FormEvent)=>{
    event.preventDefault();
    if(!details||busy||!canWrite||(mode==="copy"&&!canCopy))return;
    if(mode==="edit"&&!canEdit)return;
    if(archived&&mode==="copy"&&!taxReviewed){setError("Arşiv kaynaklı belgede KDV bilgisi kesin değil. Kaydetmeden önce oranları kontrol edip onaylayın.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      let saved:Entry;
      if(isArchiveEdit){
        saved=await api(archivePath,{method:"PATCH",body:JSON.stringify({
          expectedRevision:Number(current.revision),date,amount:Number(amount),description,
          lines:lines.filter(l=>l.productName.trim()).map(l=>({
            productName:l.productName.trim(),quantity:number(l.quantity),unit:l.unit.trim(),
            unitPrice:number(l.unitPrice),lineTotal:number(l.lineTotal),
            productId:l.productId?Number(l.productId):null
          }))
        })});
      }else{
        if(mode==="copy"&&current.kind==="sale"&&shippingType.trim().toLocaleLowerCase("tr-TR")==="ambar"&&!freightCompanyId)throw Error("Gönderim için kayıtlı ambar firması seçin.");
        if(shippingType&&(!Number.isInteger(Number(packageCount))||Number(packageCount)<1||Number(packageCount)>999999))throw Error("Toplam koli miktarını girin.");
        if(!parties.some(p=>str(p.id)===partyId))throw Error("Fatura için cari hesap seçin.");
        const submitLines=lines.map(l=>({
          productId:Number(l.productId),quantity:number(l.quantity),
          unitPrice:number(l.unitPrice),taxRate:number(l.taxRate)
        }));
        if(submitLines.some(l=>!l.productId))throw Error("Her ürün için stoktaki karşılığını seçin. Kaynağı eşleşmeyen arşiv ürünlerini kontrol edin.");
        const payload:Entry={partyId:Number(partyId),kind:str(current.kind),
          date,lines:submitLines,shippingType,shippingCarrierName:shippingCarrierName||null,...shippingCostFormPayload(str(current.kind),shippingType,shippingCostPayer,shippingCostAmount,mode==="copy"),freightCompanyId:!purchaseDocument&&current.kind==="sale"&&shippingType.trim().toLocaleLowerCase("tr-TR")==="ambar"&&freightCompanyId?Number(freightCompanyId):null,packageCount:shippingType&&packageCount?Number(packageCount):null,...(purchaseDocument&&time?{time}:{})};
        if(mode==="edit")payload.expectedRevision=Number(current.revision);
        else payload.requestKey=crypto.randomUUID();
        saved=await api(mode==="edit"?standardPath:base+"/invoices",{
          method:mode==="edit"?"PATCH":"POST",body:JSON.stringify(payload)
        });
      }
      if(mode==="copy"){
        navigate("/dukkan/faturalar/"+encodeURIComponent(str(saved.id))+"?storeId="+encodeURIComponent(storeId)+"&mode=view",{replace:true});
      }else{
        setMode("view");
        navigate(urlFor("view"),{replace:true});
        await load("view");
        setNotice("Fatura değişiklikleri kaydedildi.");
      }
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const saveStockCodeMappings=async()=>{
    if(!details||!archived||!canEdit||busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      await api(archivePath+"/stock-codes",{
        method:"PATCH",body:JSON.stringify({
          expectedRevision:Number(current.revision),
          mappings:details.lines.map(line=>({
            lineId:Number(line.id),
            productId:stockCodeMappings[str(line.id)]?Number(stockCodeMappings[str(line.id)]):null
          }))
        })
      });
      await load();
      setNotice("Stok kodu eşleştirmeleri kaydedildi. Yeni PDF ve yazdırma çıktısında görünecek.");
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const remove=async()=>{
    if(!canDelete||!details||busy)return;
    if(!window.confirm("Belge "+current.invoice_no+" silinsin mi? "+(current.b2b_order_id?"B2B siparişi iptal edilmez ve doğrulanmış tahsilat korunur. Stok ve satış borcu geri alınır. ":archived?"Cari etkisi geri alınacak; stok değişmeyecek.":"Stok, bağlantılı B2B stok ve cari etkisi geri alınacak.")+" İşlemin denetim kaydı korunacaktır."))return;
    setBusy(true);setError("");
    try{
      await api(archived?archivePath:standardPath,{
        method:"DELETE",body:JSON.stringify({expectedRevision:Number(current.revision)})
      });
      back();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const exportPdf=async(print:boolean)=>{
    if(!details||busy||loading||mode!=="view")return;
    const win=print?window.open("","_blank"):null;
    try{
      const fresh=await api(pdfPath);
      if(print)showDukkanInvoicePrint(await renderDukkanInvoicePdf(fresh),win);
      else await exportDukkanInvoicePdf(fresh);
    }catch(e){win?.close();setError("PDF oluşturulamadı: "+(e as Error).message);}
  };
  const viewLine=(l:InvoiceLine,i:number)=>(
    <tr key={i} className="border-b border-slate-100">
      <td className="px-3 py-3 font-medium">{l.productName||"—"}</td>
      <td className="px-3 py-3">{str(details?.lines[i]?.sku)||"—"}</td>
      <td className="px-3 py-3 text-right">{l.quantity}</td>
      <td className="px-3 py-3 text-right">{money(l.unitPrice)}</td>
      <td className="px-3 py-3 text-right">{archived?"Bilinmiyor":"%"+l.taxRate}</td>
      <td className="px-3 py-3 text-right font-semibold">{money(l.lineTotal)}</td>
    </tr>
  );
  return <div className="mx-auto h-full min-h-0 max-w-[1300px] overflow-y-auto p-4 pb-20 text-[#172945] sm:p-6">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <button type="button" className={btn} onClick={back}><ArrowLeft size={17}/> {purchaseContext?"Alış Faturalarına Dön":"Satış Faturalarına Dön"}</button>
      {details&&<div className="flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={busy||loading||mode!=="view"} title={mode!=="view"?"Önce değişiklikleri kaydedin.":undefined} onClick={()=>void exportPdf(false)}><Download size={16}/> PDF İndir</button>
        <button type="button" className={btn} disabled={busy||loading||mode!=="view"} title={mode!=="view"?"Önce değişiklikleri kaydedin.":undefined} onClick={()=>void exportPdf(true)}><FileText size={16}/> Yazdır</button>
        {!archived&&(current.kind==="sale"||current.shipping_type||(current.b2b_order_id&&canEdit))&&<button type="button" className={btn} onClick={()=>setShippingLabel("label")}><FileText size={16}/> Barkod Etiketi Yazdır</button>}
        {!archived&&current.kind==="sale"&&<button type="button" className={btn} onClick={()=>setShippingLabel("freight")}><FileText size={16}/> Ambar Gönderim Belgesi</button>}
      </div>}
    </div>
    {shippingLabel&&<DukkanShippingLabelDialog key={shippingLabel} base={base} invoiceId={numericId} mode={shippingLabel} onClose={()=>setShippingLabel(null)}/>}
    {loading?<div role="status" className="rounded-xl border bg-white p-8 text-sm">Fatura yükleniyor...</div>:!details?<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-red-800">{error||"Fatura bulunamadı."}</div>:<>
      <div className="mb-5 rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-wider text-sky-700">Çalışkan Dükkan · {purchaseDocument?"Alış Faturası":"Satış Faturası"}</p>
            <h1 className="mt-1 text-2xl font-black">Fatura {current.invoice_no}</h1>
            <p className="mt-1 text-sm text-slate-500">{current.party_name} · {str(current.issued_at).slice(0,10)}</p></div>
          <div className="text-right"><div className="text-xs text-slate-500">Fatura tutarı</div><div className="text-xl font-black">{money(current.grand_total)}</div></div>
        </div>
        {archived&&<div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          <AlertTriangle size={18} className="shrink-0"/>
          <span>Bu kayıt cari ekstresinden aktarılmış bir arşiv belgesidir. Ürün stoklarına işlememiştir. Düzenleme ve silme mevcut cari kaydı etkiler; kaynak dosya geçmişi denetim için korunur. KDV bilgileri kaynaktan doğrulanamayabilir.</span>
        </div>}
        {current.b2b_order_id&&<p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">B2B siparişi: {current.source_document_no||current.b2b_order_id}. Doğrulanmış tahsilat korunur. Düzenleme yalnızca Dükkan faturasını değiştirir; kopya bağımsız satış olarak kaydedilir.</p>}
        {current.shipping_type&&<p className="mt-3 text-sm font-semibold">{(current.kind==="sale"&&shippingCostNote(current))||("Gönderim: "+current.shipping_type+(current.package_count?" · "+current.package_count+" Koli":""))}</p>}
        <p className="mt-3 text-xs text-slate-500">{details.disclaimer||"Dahili ön muhasebe belgesidir, resmî e-Fatura değildir."}</p>
      </div>
      <div className="mb-5 flex flex-wrap gap-2">
        <button className={btn} type="button" onClick={()=>switchMode("view")}>Görüntüle</button>
        {canEdit&&<button className={btn} type="button" onClick={()=>switchMode("edit")}><Pencil size={15}/> Düzenle</button>}
        {canCopy&&<button className={btn} type="button" onClick={()=>switchMode("copy")}><Copy size={15}/> Kopyala</button>}
        {canDelete&&<button className={btn+" border-rose-200 text-rose-700"} type="button" onClick={()=>switchMode("delete")}><Trash2 size={15}/> Sil</button>}
      </div>
      {error&&<p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
      {notice&&<p role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17}/>{notice}</p>}
      {mode==="delete"?<section className="max-w-2xl rounded-2xl border border-red-200 bg-white p-6">
        <h2 className="text-xl font-black text-red-800">Faturayı sil</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">Bu işlem faturayı aktif listeden kaldırır ve cari etkisini geri alır. {archived?"Arşiv belgesi olduğundan stok değişmez.":"Stok ve bağlantılı B2B stok etkisi de geri alınır. Yetersiz stok varsa işlem tamamen iptal edilir."} Bağımsız tahsilat ve ödemeler korunur. Denetim geçmişi saklanır.</p>{current.b2b_order_id&&<p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">B2B siparişi otomatik iptal edilmez veya iade edilmez. Tahsilat cari alacak olarak korunur. Sevk edilmiş veya fiziksel iadesi işlenmiş siparişlerde silme engellenir. Yeniden faturalama için muhasebe kontrolü gerekir.</p>}
        <div className="mt-5 flex flex-wrap gap-3">
          <button className={btn} onClick={()=>switchMode("view")}>Vazgeç</button>
          {canDelete&&<button className={primary+" bg-red-700 hover:bg-red-800"} disabled={busy} onClick={()=>void remove()}><Trash2 size={16}/>{busy?"İşleniyor":"Silmeyi Onayla"}</button>}
        </div>
      </section>:readOnly?<><section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div><div className="text-xs text-slate-500">Cari hesap</div><strong>{current.party_name}</strong></div>
          <div><div className="text-xs text-slate-500">Tarih</div><strong>{str(current.issued_at).slice(0,10)}{purchaseDocument&&current.issued_time?" · "+str(current.issued_time).slice(0,5):""}</strong></div>
          <div><div className="text-xs text-slate-500">İşlem türü</div><strong>{({sale:"Satış",sale_return:"Satış İadesi",purchase:"Alış",purchase_return:"Alış İadesi"} as Record<string,string>)[str(current.kind)]||str(current.kind)}</strong></div>
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-slate-100 text-xs text-slate-600"><tr>
          {["Ürün","Stok Kodu","Miktar","Birim Fiyat","KDV","Tutar"].map(x=><th key={x} className="px-3 py-3">{x}</th>)}
        </tr></thead><tbody>{details.lines.length?lines.map(viewLine):<tr><td colSpan={6} className="p-6 text-center text-slate-500">Kaynak belgede ürün satırı bulunmuyor.</td></tr>}</tbody></table></div>
      </section>        {archived&&details.lines.length>0&&<section className="mt-5 rounded-2xl border border-sky-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-black">Arşiv ürünlerinin stok kodları</h2>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                Ürün adı mağaza kataloğunda tek bir kayıtla eşleşirse stok kodu otomatik gösterilir.
                Eşleşmeyenleri aşağıdan stok kaydına bağlayın; PDF ve yazdırma şablonu bu kodları kullanır.
              </p>
            </div>
            {canEdit&&<button className={primary} type="button" disabled={busy} onClick={()=>void saveStockCodeMappings()}>
              <Save size={15}/>{busy?"Kaydediliyor...":"Stok Kodlarını Kaydet"}
            </button>}
          </div>
          <div className="grid gap-2">
            {details.lines.map((line:Entry,index:number)=><label key={str(line.id)} className="grid items-center gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <span className="min-w-0 text-xs font-semibold">{index+1}. {line.product_name}
                <span className="mt-1 block font-normal text-slate-500">Mevcut kod: {line.sku||"Eşleştirilmedi"}</span>
              </span>
              <select className={field} disabled={!canEdit||busy}
                value={stockCodeMappings[str(line.id)]||""}
                onChange={event=>setStockCodeMappings(current=>({...current,[str(line.id)]:event.target.value}))}
                aria-label={str(line.product_name)+" stok kodu eşleştirmesi"}>
                <option value="">Stok kodu bulunamadı / eşleştirme yok</option>
                {products.map(product=><option key={str(product.id)} value={str(product.id)}>
                  {str(product.sku)} · {str(product.name)}
                </option>)}
              </select>
            </label>)}
          </div>
          <p className="mt-3 text-xs text-slate-500">Bu eşleştirme yalnız ürün kodunu bağlar. Cari bakiye, stok adedi ve fiyat değiştirilmez.</p>
        </section>}</>:<form onSubmit={submit} className="space-y-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 text-base font-black">{mode==="copy"?"Yeni fatura taslağı":"Faturayı düzenle"}</h2>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="min-w-0 text-xs font-semibold">Cari hesap
              <DukkanInvoicePicker kind="party" items={parties} value={partyId} onChange={setPartyId} disabled={isArchiveEdit||busy||(mode==="edit"&&Boolean(current.b2b_order_id))} className="mt-1"/>
            </div>
            <label className="text-xs font-semibold">Fatura tarihi
              <input className={field+" mt-1"} type="date" required value={date} onChange={e=>setDate(e.target.value)}/>
            </label>
            {purchaseDocument&&!isArchiveEdit&&<label className="text-xs font-semibold">Fatura saati<input className={field+" mt-1"} type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>}
            <div className="flex flex-col justify-end gap-1 text-xs"><span className="font-semibold">Belge numarası</span><span className="rounded-xl bg-slate-50 p-3">{mode==="copy"?"Kaydetme sırasında yeni numara oluşturulur":current.invoice_no}</span></div>
          </div>
          {!isArchiveEdit&&<DukkanShippingType base={base} value={shippingType} onChange={v=>{if(v!==shippingType){setShippingCarrierName("");setShippingCostPayer("");setShippingCostAmount("");}setShippingType(v);if(v.trim().toLocaleLowerCase("tr-TR")!=="ambar")setFreightCompanyId("");}} freightCompanyId={freightCompanyId} freightCompanyName={current.freight_snapshot?.name} onFreightCompanyChange={!purchaseDocument&&current.kind==="sale"?setFreightCompanyId:undefined} packageCount={packageCount} onPackageCountChange={setPackageCount} carrierName={shippingCarrierName} onCarrierChange={setShippingCarrierName} shippingCost={current.kind==="sale"?{payer:shippingCostPayer,amount:shippingCostAmount,onChange:(payer,amount)=>{setShippingCostPayer(payer);setShippingCostAmount(amount);},required:mode==="copy"}:undefined} disabled={busy}/>}
          {isArchiveEdit&&<div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="text-xs font-semibold">Cari ekstresindeki toplam tutar (TL)
              <DukkanMoneyInput className={field+" mt-1"} required min="0" value={amount} onValueChange={v=>setAmount(v)}/>
            </label>
            <label className="text-xs font-semibold">Açıklama
              <input className={field+" mt-1"} maxLength={800} value={description} onChange={e=>setDescription(e.target.value)}/>
            </label>
          </div>}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-black">Fatura Ürün Kalemleri</h2>
            <div className="flex flex-wrap items-center gap-2"><span className="rounded-lg bg-sky-50 px-3 py-2 text-xs font-bold text-[#174777]">Toplam miktar: {quantityLabel}</span>{!isArchiveEdit&&<><span className="text-xs font-semibold text-slate-600">Tüm satırlara KDV:</span>{["0","10","20"].map(rate=><button type="button" key={rate} disabled={busy} aria-pressed={lines.length>0&&lines.every(l=>Number(l.taxRate)===Number(rate))} onClick={()=>setLines(old=>old.map(l=>({...l,taxRate:rate})))} className={"rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-40 "+(lines.length>0&&lines.every(l=>Number(l.taxRate)===Number(rate))?"border-[#122a51] bg-[#122a51] text-white":"border-slate-200 bg-white text-[#174777] hover:bg-sky-50")}>%{rate}</button>)}</>}</div>
            <button type="button" className={btn} onClick={()=>setLines(v=>v.length<200?[...v,blank()]:v)} disabled={busy||lines.length>=200}><Plus size={15}/> Satır Ekle</button>
          </div>
          <div className="dukkan-invoice-lines space-y-2">{lines.map((line,index)=><div className="dukkan-invoice-row" data-archive={isArchiveEdit} key={index}>
            {isArchiveEdit?
              <label className="dukkan-line-product"><span className="dukkan-line-label">Ürün adı</span>
                <input className={field+" mt-1"} value={line.productName} required onChange={e=>changeLine(index,"productName",e.target.value)}/>
              </label>:
              <div className="dukkan-line-product"><span className="dukkan-line-label">Stoktan ürün seçimi</span>
                <DukkanInvoicePicker kind="product" items={products} value={line.productId} onChange={v=>changeLine(index,"productId",v)} onSelectMany={ids=>applyInvoiceProductSelection(index,ids)} maxSelection={201-lines.length} disabled={busy} className="dukkan-line-picker" storeId={storeId} partyId={partyId} priceKind={String(current.kind).startsWith("purchase")?"purchase":"sale"} onRefreshProducts={["owner","manager"].includes(role)?refreshInvoiceProducts:undefined}/>
                {archived&&line.productName&&<span className="mt-1 block text-[11px] text-amber-800">Kaynak: {line.productName}</span>}
                <DukkanInvoiceStockWarning warning={stockWarnings.get(line.productId)}/>
              </div>}
            <label className="dukkan-line-field"><span className="dukkan-line-label">Miktar</span>
              <input className={field+" mt-1"} type="number" min={wholePieceQuantity(line)?"1":"0.001"} step={wholePieceQuantity(line)?"1":"0.001"} inputMode={wholePieceQuantity(line)?"numeric":"decimal"} required value={line.quantity} onChange={e=>changeLine(index,"quantity",e.target.value)} onBlur={e=>changeLine(index,"quantity",normalizeInvoiceQuantity(e.currentTarget.value))}/>
            </label>
            <label className="dukkan-line-field"><span className="dukkan-line-label">{isArchiveEdit?"Birim fiyat (TL)":"Birim fiyat (KDV hariç)"}</span>
              <DukkanMoneyInput className={field+" mt-1"} min="0" required value={line.unitPrice} onValueChange={v=>changeLine(index,"unitPrice",v)}/>
            </label>
            {isArchiveEdit?
              <label className="dukkan-line-field"><span className="dukkan-line-label">Tutar (TL)</span>
                <DukkanMoneyInput className={field+" mt-1"} min="0" required value={line.lineTotal} onValueChange={v=>changeLine(index,"lineTotal",v)}/>
              </label>:
              <label className="dukkan-line-field"><span className="dukkan-line-label">KDV (%)</span>
                <select className={field+" mt-1"} aria-label="KDV (%)" value={["0","10","20"].includes(String(Number(line.taxRate)))?String(Number(line.taxRate)):line.taxRate} onChange={e=>changeLine(index,"taxRate",e.target.value)}>{["0","10","20"].map(rate=><option key={rate} value={rate}>%{rate}</option>)}{!["0","10","20"].includes(String(Number(line.taxRate)))&&<option value={line.taxRate}>%{line.taxRate} (mevcut)</option>}</select>
              </label>}
            {!isArchiveEdit&&<div className="dukkan-line-total"><span className="dukkan-line-label">Tutar (TL)</span><output className="dukkan-line-total-value">{money(itemTotal(line))}</output></div>}
            <div className="dukkan-line-action"><span className="dukkan-line-label">İşlem</span>
              <button type="button" title="Kalemi kaldır" aria-label="Kalemi kaldır" disabled={busy||(lines.length<=1&&!isArchiveEdit)} onClick={()=>setLines(old=>old.filter((_,i)=>i!==index))}><Trash2 size={15}/> Kaldır</button>
            </div>
          </div>)}</div>
          {!isArchiveEdit&&<div className="mt-4 flex flex-wrap items-center justify-end gap-4"><span className="text-sm font-semibold text-slate-600">Toplam miktar: {quantityLabel}</span><p className="text-right text-lg font-black">Toplam: {money(total)}</p></div>}
          {isArchiveEdit&&<p className="mt-3 text-xs text-slate-500">Ürün satırları bilgi amaçlıdır. Arşiv tutarı cari ekstredeki tutar alanından güncellenir; stok ve KDV kaydı oluşturulmaz.</p>}
        </section>
        {mode==="copy"&&archived&&<label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <input className="mt-1" type="checkbox" checked={taxReviewed} onChange={e=>setTaxReviewed(e.target.checked)}/>
          <span>Arşiv belgesinde KDV doğrulanamadığından taslakta %0 gösterilir. Ürün eşleştirmelerini, fiyatları ve doğru KDV oranlarını kontrol ettim.</span>
        </label>}
        <div className="flex flex-wrap justify-end gap-3">
          <button className={btn} type="button" onClick={()=>switchMode("view")}>Vazgeç</button>
          <button className={primary} disabled={busy||!canWrite||(mode==="edit"&&!canEdit)||(mode==="copy"&&!canCopy)} type="submit"><Save size={16}/>{busy?"Kaydediliyor...":mode==="copy"?"Yeni Fatura Oluştur":"Değişiklikleri Kaydet"}</button>
        </div>
      </form>}
    </>}
  </div>;
}
