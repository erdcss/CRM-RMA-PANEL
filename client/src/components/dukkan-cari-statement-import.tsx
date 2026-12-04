import {useEffect,useMemo,useState} from "react";
import {DukkanCariSearchPicker,type SearchableCari} from "./dukkan-cari-search-picker";
import {AlertTriangle,CheckCircle2,ChevronDown,FileText,FileUp,Loader2,ShieldCheck} from "lucide-react";

export type LegacyLine={
  productName:string;quantity:number;unit:string;unitPrice:number;
  discountedUnitPrice:number|null;lineTotal:number;
};
export type LegacyEntry={
  date:string;dueDate:string|null;
  kind:"opening"|"sale"|"purchase"|"collection"|"payment"|"other";
  documentNo:string;description:string;debit:number;credit:number;
  sourceBalance:number|null;sourcePage:number;lines:LegacyLine[];
};
export type LegacyStatement={
  party:{name:string;sourceCariNo:string;currency:string;sourceCompany:string;
    reportDate:string;periodStart:string;periodEnd:string};
  entries:LegacyEntry[];declaredClosingBalance:number|null;warnings:string[];pageCount:number;
};
type Preview={
  sha256:string;filename:string;statement:LegacyStatement;duplicate:boolean;
  existingParty:{id:number|string;name:string;source_cari_no:string|null;account_code?:string|null}|null;
  identityMismatch?:boolean;identityConflict?:boolean;
  existingLedger:{count:number;balance:number;canReplaceOpening:boolean};
  summary:{entryCount:number;invoiceCount:number;invoiceLineCount:number;
    debit:number;credit:number;balance:number;reportedBalance:number|null;
    warnings:string[];blockingMismatches:string[];earliest:string;latest:string};
};
type Props={base:string;onImported:(result:{partyId:number;entryCount:number;invoiceLineCount:number})=>void};
const fmt=(n:number)=>n.toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const kindLabel:Record<LegacyEntry["kind"],string>={
  opening:"Açılış",sale:"Satış Faturası",purchase:"Alış Faturası",
  collection:"Tahsilat",payment:"Ödeme",other:"Diğer",
};
const input="h-10 w-full min-w-0 rounded-lg border border-[#dce6f1] bg-white px-2.5 text-xs text-[#152f51] outline-none focus:border-sky-400";
const round=(v:number)=>Math.round((v+Number.EPSILON)*100)/100;
const num=(value:string)=>Number(value);
const valid=(v:number)=>Number.isFinite(v)&&v>=0&&Math.abs(v*100-Math.round(v*100))<0.00001;
async function request(url:string,body:unknown){
  const res=await fetch(url,{method:"POST",credentials:"include",cache:"no-store",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const json=await res.json().catch(()=>({}));
  if(!res.ok)throw Error(json.error||"Cari ekstre içe aktarılamadı.");
  return json;
}
async function asBase64(file:File):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(Error("Dosya okunamadı."));
    reader.onload=()=>resolve(String(reader.result||"").split(",")[1]||"");
    reader.readAsDataURL(file);
  });
}
export function DukkanCariStatementImport({base,onImported}:Props){
  const [file,setFile]=useState<File|null>(null);
  const [parties,setParties]=useState<SearchableCari[]>([]);
  const [partyId,setPartyId]=useState("");
  const [partiesLoading,setPartiesLoading]=useState(true);
  const [partiesError,setPartiesError]=useState("");
  const [retry,setRetry]=useState(0);
  const [confirmIdentityMismatch,setConfirmIdentityMismatch]=useState(false);
  const [url,setUrl]=useState("");
  const [preview,setPreview]=useState<Preview|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [confirmExisting,setConfirmExisting]=useState(false);
  const [replaceOpening,setReplaceOpening]=useState(false);
  const [expandAll,setExpandAll]=useState(false);
  useEffect(()=>{
    if(!file){setUrl("");return;}
    const obj=URL.createObjectURL(file);setUrl(obj);
    return()=>URL.revokeObjectURL(obj);
  },[file]);
  useEffect(()=>{
    const controller=new AbortController();
    setPartiesLoading(true);setPartiesError("");setParties([]);setPartyId("");setPreview(null);
    void fetch(base+"/data/parties",{credentials:"include",cache:"no-store",signal:controller.signal})
      .then(async res=>{const data=await res.json();if(!res.ok||!Array.isArray(data))throw Error(data.error||"Cari hesaplar alınamadı.");if(!controller.signal.aborted)setParties(data);})
      .catch(e=>{if(!controller.signal.aborted)setPartiesError(e.message);})
      .finally(()=>{if(!controller.signal.aborted)setPartiesLoading(false);});
    return()=>controller.abort();
  },[base,retry]);
  const selectedParty=parties.find(p=>String(p.id)===partyId);
  const changeParty=(id:string)=>{
    setPartyId(id);setPreview(null);setConfirmed(false);setConfirmExisting(false);
    setReplaceOpening(false);setConfirmIdentityMismatch(false);setError("");setSuccess("");
  };
  const document=preview?.statement;
  const summary=useMemo(()=>{
    if(!document)return null;
    const debit=round(document.entries.reduce((sum,e)=>sum+e.debit,0));
    const credit=round(document.entries.reduce((sum,e)=>sum+e.credit,0));
    const balance=round(debit-credit);
    const invoices=document.entries.filter(e=>e.kind==="sale"||e.kind==="purchase");
    const mismatches:string[]=[
      ...document.warnings.filter(w=>/hareket atlandı|sütunları ayrıştırılamadı/i.test(w)),
    ];
    invoices.forEach(e=>{
      const amount=round(e.debit+e.credit);
      const lines=round(e.lines.reduce((sum,line)=>sum+line.lineTotal,0));
      if(!e.lines.length)mismatches.push(e.documentNo+": faturanın ürün satırları eksik.");
      else if(Math.abs(amount-lines)>0.05)mismatches.push(
        e.documentNo+": fatura toplamı "+fmt(amount)+", ürün satırları toplamı "+fmt(lines));
    });
    const movementChecks:{index:number;calculated:number;printed:number}[]=[];
    let previousBalance=0;
    document.entries.forEach((entry,index)=>{
      const calculated=round(previousBalance+entry.debit-entry.credit);
      if(entry.sourceBalance!==null){
        if(Math.abs(calculated-entry.sourceBalance)>0.02){
          mismatches.push(entry.documentNo+" (sayfa "+entry.sourcePage+
            "): hesaplanan hareket bakiyesi "+fmt(calculated)+
            ", PDF satır bakiyesi "+fmt(entry.sourceBalance)+".");
          movementChecks.push({index,calculated,printed:entry.sourceBalance});
        }
        previousBalance=entry.sourceBalance;
      }else previousBalance=calculated;
    });
    if(document.declaredClosingBalance!==null&&Math.abs(balance-document.declaredClosingBalance)>0.02)
      mismatches.push("Belge kapanış bakiyesi "+fmt(document.declaredClosingBalance)+
        ", hareketlerin toplam bakiyesi "+fmt(balance)+".");
    return {debit,credit,balance,invoiceCount:invoices.length,
      lineCount:invoices.reduce((a,e)=>a+e.lines.length,0),mismatches,movementChecks};
  },[document]);
  const analyze=async()=>{
    if(!file||!selectedParty||busy)return;
    if(file.type!=="application/pdf"||file.size>8_000_000||file.size<64){
      setError("PDF seçin; dosya 8 MB sınırını aşmamalıdır.");return;
    }
    setBusy(true);setError("");setSuccess("");setPreview(null);setConfirmed(false);
    setConfirmExisting(false);setReplaceOpening(false);setConfirmIdentityMismatch(false);
    try{
      const data=await request(base+"/ai-documents/preview-cari-statement",{
        filename:file.name,mimeType:"application/pdf",base64:await asBase64(file),partyId:Number(partyId),
      }) as Preview;
      if(String(data.existingParty?.id)!==partyId)throw Error("Analiz hedefi seçilen cari ile eşleşmiyor.");
      setPreview(data);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const editParty=(field:"name"|"sourceCariNo",value:string)=>{
    setPreview(p=>p?{...p,statement:{...p.statement,
      party:{...p.statement.party,[field]:value}}}:p);
    setConfirmed(false);setConfirmIdentityMismatch(false);
  };
  const editRow=(i:number,patch:Partial<LegacyEntry>)=>{
    setPreview(p=>p?{...p,statement:{...p.statement,
      entries:p.statement.entries.map((entry,index)=>index===i?{...entry,...patch}:entry)}}:p);
    setConfirmed(false);
  };
  const editLine=(row:number,line:number,patch:Partial<LegacyLine>)=>{
    setPreview(p=>p?{...p,statement:{...p.statement,
      entries:p.statement.entries.map((entry,index)=>index===row?
        {...entry,lines:entry.lines.map((item,k)=>k===line?{...item,...patch}:item)}:entry)}}:p);
    setConfirmed(false);
  };
  const addLine=(row:number)=>{
    const entry=document?.entries[row];
    if(!entry||entry.lines.length>=500)return;
    editRow(row,{lines:[...entry.lines,{productName:"Yeni ürün",quantity:1,
      unit:"ADET",unitPrice:0,discountedUnitPrice:null,lineTotal:0}]});
  };
  const removeLine=(row:number,line:number)=>{
    const entry=document?.entries[row];
    if(!entry)return;
    editRow(row,{lines:entry.lines.filter((_,i)=>i!==line)});
  };
  const importData=async()=>{
    if(!preview||!document||!summary||busy||preview.duplicate||summary.mismatches.length||!selectedParty||String(preview.existingParty?.id)!==partyId||preview.identityConflict)return;
    if(identityMismatch&&!confirmIdentityMismatch){setError("Belge ile seçili cari arasındaki farkı ayrıca onaylayın.");return;}
    if(!confirmed){setError("İçe aktarmadan önce kontrol ve onay kutusunu işaretleyin.");return;}
    if(preview.existingLedger.count>0&&!confirmExisting){
      setError("Mevcut cari hareketlerinin etkileneceğini ayrıca onaylamalısınız.");return;
    }
    if(document.entries.some(e=>!valid(e.debit)||!valid(e.credit)||((e.debit===0)===(e.credit===0))))
      {setError("Borç / alacak alanları geçerli ve yalnızca bir tanesi dolu olmalı.");return;}
    if(!window.confirm(selectedParty.name+" (#"+partyId+") hesabına "+document.entries.length+" tarihli cari hareket ve "+summary.lineCount+
      " fatura ürün satırı kaydedilecek. Bu işlem güncel cari bakiyeyi etkiler. Onaylıyor musunuz?"))return;
    setBusy(true);setError("");
    try{
      const result=await request(base+"/ai-documents/import-cari-statement",{
        filename:preview.filename,sha256:preview.sha256,statement:document,
        partyId:Number(partyId),selectedParty:true,confirmIdentityMismatch,confirmed:true,
        confirmExisting:confirmExisting,replaceOpening,
      });
      setSuccess("İçe aktarıldı: "+result.entryCount+" hareket, "+
        result.invoiceCount+" arşiv faturası ve "+result.invoiceLineCount+
        " ürün satırı. Bakiye "+fmt(Number(result.balance))+
        ". Satış/alış faturaları orijinal tarihleriyle ilgili fatura listelerine eklendi; stok ve cari hareketleri ikinci kez işlenmedi.");
      onImported({partyId:Number(result.partyId),
        entryCount:Number(result.entryCount),invoiceLineCount:Number(result.invoiceLineCount)});
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const identityMismatch=Boolean(preview?.identityMismatch||(
    preview?.existingParty&&document&&(
      preview.existingParty.name.trim().toLocaleLowerCase("tr-TR")!==document.party.name.trim().toLocaleLowerCase("tr-TR")||
      (preview.existingParty.source_cari_no&&preview.existingParty.source_cari_no.trim()!==document.party.sourceCariNo.trim())
    )));
  return <div className="grid min-h-0 gap-5 overflow-auto p-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
    <div className="space-y-3">
      <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-[#245481]">
        <strong>Detaylı cari hareket aktarımı</strong>
        <p>PDF'deki tüm sayfalar okunur; açılış, satış/alış, tahsilat, ödeme ve fatura ürün satırları tarihleriyle hazırlanır.</p>
      </div>
      <div className="rounded-xl border border-sky-200 bg-white p-3 space-y-2">
        <h4 className="text-xs font-black text-[#183b62]">Hareketlerin Aktarılacağı Cari Hesap *</h4>
        {partiesLoading?<p className="text-xs text-slate-500">Cari hesaplar yükleniyor...</p>:partiesError?
          <p role="alert" className="text-xs text-red-700">{partiesError} <button type="button" className="underline" onClick={()=>setRetry(n=>n+1)}>Tekrar dene</button></p>:
          <fieldset disabled={busy} className="min-w-0"><DukkanCariSearchPicker parties={parties} value={partyId} onChange={changeParty} showInternalId/></fieldset>}
        {selectedParty?<p className="rounded-lg bg-sky-50 p-2 text-xs text-[#245481]"><strong>{selectedParty.name}</strong> · Kart #{partyId}{selectedParty.source_cari_no?" · Cari No: "+selectedParty.source_cari_no:""}</p>:<p className="text-xs text-slate-500">Önce mevcut cari kartı seçin. Yeni cari kartı oluşturulmaz.</p>}
      </div>
      <label className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-sky-200 p-4 text-sm font-semibold">
        <FileUp size={20} className="text-[#1676b4]"/>
        <span className="min-w-0 truncate">{file?.name||"Cari hesap ekstresi PDF seçin (en fazla 8 MB)"}</span>
        <input type="file" accept=".pdf,application/pdf" className="sr-only" disabled={busy}
          onChange={e=>{setFile(e.target.files?.[0]||null);setPreview(null);setConfirmed(false);setConfirmExisting(false);setReplaceOpening(false);setConfirmIdentityMismatch(false);setError("");setSuccess("");}}/>
      </label>
      {url&&<iframe title="Cari hesap ekstresi PDF önizlemesi" src={url}
        className="h-[360px] w-full rounded-xl border border-slate-200"/>}
      <button type="button" disabled={!file||!selectedParty||busy} onClick={()=>void analyze()}
        className="flex w-full min-h-11 items-center justify-center gap-2 rounded-xl bg-[#123d6a] px-4 py-3 text-sm font-bold text-white disabled:opacity-40">
        {busy?<Loader2 size={16} className="animate-spin"/>:<FileText size={17}/>}
        {busy?"İşleniyor…":"PDF'deki Tüm Hareketleri Analiz Et"}
      </button>
      <p className="text-[11px] leading-5 text-slate-500">
        Eski hareketler arşiv cari bakiyesine işlenir. Stok, banka, POS veya resmî
        e-fatura kayıtlarında yeniden satış / ödeme yapılmaz.
      </p>
    </div>
    <div className="min-w-0 space-y-3">
      {!preview?<div className="rounded-xl border border-[#e3eaf4] bg-white p-5 text-sm text-slate-500">
        Cari hesabı ve belgeyi seçip analiz edin. Cari numarası, işlem tarihleri, belge numaraları,
        tutarlar ve satış faturalarının ürünleri ayrı ayrı listelenecek.
      </div>:<>
        <div className="rounded-xl border border-[#dbe8f5] bg-[#f6faff] p-4">
          <h4 className="font-black text-[#183b62]">Belgeden Okunan Cari</h4>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">Cari No
              <input className={input+" mt-1"} maxLength={80}
                value={document?.party.sourceCariNo||""}
                onChange={e=>editParty("sourceCariNo",e.target.value)}/>
            </label>
            <label className="text-xs font-semibold text-slate-600">Cari Adı
              <input className={input+" mt-1"} maxLength={180}
                value={document?.party.name||""}
                onChange={e=>editParty("name",e.target.value)}/>
            </label>
          </div>
          <p className="mt-2 text-[11px] text-[#59718d]">
            {document?.pageCount} sayfa · {document?.party.sourceCompany||"Kaynak firma belirtilmedi"} ·
            Para birimi: {document?.party.currency} · {document?.party.periodStart||"?"} — {document?.party.periodEnd||"?"}
          </p>
          <p className="mt-2 text-xs font-bold text-[#2b5b89]">
            {preview.existingParty?
              "Aktarım hedefi: "+preview.existingParty.name+" (#"+preview.existingParty.id+")":
              "Cari hesap seçilmedi."}
          </p>
        </div>
        {summary&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ["Hareket",document?.entries.length||0],["Fatura",summary.invoiceCount],
            ["Ürün Satırı",summary.lineCount],["Net Bakiye",fmt(summary.balance)],
          ].map(([k,v])=><div key={String(k)} className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-[10px] font-bold text-slate-500">{k}</p>
            <p className="mt-1 break-words text-sm font-black text-[#193d64]">{v}</p>
          </div>)}
        </div>}
        {summary&&<p className="text-xs text-slate-600">
          Borç: <strong>{fmt(summary.debit)}</strong> · Alacak: <strong>{fmt(summary.credit)}</strong>
          {document?.declaredClosingBalance!==null&&
            <> · Belgede son bakiye: <strong>{fmt(document?.declaredClosingBalance??0)}</strong></>}
        </p>}
        {preview.duplicate&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-bold text-red-700">
          Bu dosya daha önce içe aktarılmış. Yeniden aktarım engellendi.
        </p>}
        {preview.identityConflict?<p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-bold text-red-700">Belgedeki cari numarası başka bir hesaba ait. Aktarım engellendi. Doğru cari kartını seçip yeniden analiz edin.</p>:
          identityMismatch&&<label className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800"><input type="checkbox" checked={confirmIdentityMismatch} disabled={busy} onChange={e=>{setConfirmIdentityMismatch(e.target.checked);setConfirmed(false);}}/><span>Belgedeki cari adı veya numarası seçilen kartla farklı. Belgenin <strong>{selectedParty?.name} (#{partyId})</strong> hesabına ait olduğunu ayrıca doğruluyorum.</span></label>}
        {preview.existingLedger.count>0&&summary&&<div className="space-y-3 rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900">
          <h5 className="flex items-center gap-2 font-extrabold">
            <AlertTriangle size={16}/> Bu cari hesapta mevcut finansal kayıtlar var
          </h5>
          <p>Mevcut {preview.existingLedger.count} hareketin cari bakiyesi: <strong>{fmt(preview.existingLedger.balance)}</strong>.
            Yeni belgenin net tutarı: <strong>{fmt(summary.balance)}</strong>.
          </p>
          <p className="font-semibold">
            {replaceOpening?
              "Önceki açılış kaydı silinmeden mahsup edilecek; yeni belge hareketleri tarihleriyle kaydedilecek.":
              "Mahsup seçilmezse aktarım sonrası tahmini bakiye: "+
              fmt(preview.existingLedger.balance+summary.balance)+
              ". Önceki bakiye de aynı hareketleri kapsıyorsa çift kayıt oluşabilir."}
          </p>
          {preview.existingLedger.canReplaceOpening&&<label className="flex cursor-pointer gap-2 rounded-lg border border-amber-200 bg-white p-3">
            <input type="checkbox" checked={replaceOpening}
              onChange={e=>{setReplaceOpening(e.target.checked);setConfirmExisting(false);setConfirmed(false);}}
              className="mt-0.5 accent-orange-700"/>
            <span><strong>Önceki tek açılış bakiyesini mahsup et.</strong>
              Orijinal kayıt denetim için saklanır, ancak yeni ayrıntılı ekstre bu bakiyenin yerine geçer.</span>
          </label>}
          <label className="flex cursor-pointer gap-2">
            <input type="checkbox" checked={confirmExisting}
              onChange={e=>setConfirmExisting(e.target.checked)}
              className="mt-0.5 accent-orange-700"/>
            <span>Mevcut hareket ve yeni ekstre arasındaki bakiye etkisini inceledim; bu işlem sonucunu onaylıyorum.</span>
          </label>
        </div>}
        {!!summary?.mismatches.length&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <h5 className="flex items-center gap-2 font-black"><AlertTriangle size={16}/> Tutar kontrolü – kayıt öncesi düzeltme gerekli</h5>
          {summary.mismatches.map((x,i)=><p key={i} className="mt-1">{x}</p>)}
        </div>}
        {!!document?.warnings.length&&<details className="rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs">
          <summary className="cursor-pointer font-bold">PDF okuma uyarıları ({document.warnings.length})</summary>
          {document.warnings.map((w,i)=><p key={i} className="mt-1">{w}</p>)}
        </details>}
        <div className="flex items-center justify-between">
          <h5 className="text-sm font-extrabold text-[#1a3a62]">Tüm Tarihli Hareketler</h5>
          <button type="button" className="text-xs font-semibold text-sky-700"
            onClick={()=>setExpandAll(v=>!v)}>{expandAll?"Kalemleri Kapat":"Fatura Kalemlerini Aç"}</button>
        </div>
        <div className="max-h-[470px] space-y-2 overflow-auto rounded-xl border border-[#e2e9f2] bg-white p-2">
          {document?.entries.map((row,i)=><details key={i} open={expandAll?true:undefined}
            className="rounded-lg border border-slate-200 p-3">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-xs text-[#1b385a]">
              <ChevronDown size={14}/> <span className="font-bold">{i+1}. {kindLabel[row.kind]}</span>
              <span>{row.date} · {row.documentNo}</span>
              <span className="ml-auto font-extrabold">{fmt(row.debit||row.credit)} {row.debit>0?"Borç":"Alacak"}</span>
              {row.lines.length>0&&<span className="text-sky-700">({row.lines.length} kalem)</span>}
            </summary>
            {summary?.movementChecks.filter(x=>x.index===i).map(check=>
              <p key={i} className="mt-2 rounded-lg bg-rose-50 p-2 text-xs font-semibold text-rose-700">
                PDF satır bakiyesi {fmt(check.printed)}; önceki hareketlerle hesaplanan
                bakiye {fmt(check.calculated)}. Borç ve alacak tutarını kontrol edin.
              </p>)}
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-[11px]">İşlem Tarihi
                <input type="date" className={input} value={row.date}
                  onChange={e=>editRow(i,{date:e.target.value})}/>
              </label>
              <label className="text-[11px]">Vade Tarihi
                <input type="date" className={input} value={row.dueDate||""}
                  onChange={e=>editRow(i,{dueDate:e.target.value||null})}/>
              </label>
              <label className="text-[11px]">İşlem Türü
                <select className={input} value={row.kind}
                  onChange={e=>editRow(i,{kind:e.target.value as LegacyEntry["kind"]})}>
                  {Object.entries(kindLabel).map(([val,label])=><option key={val} value={val}>{label}</option>)}
                </select>
              </label>
              <label className="text-[11px]">Belge No
                <input className={input} value={row.documentNo}
                  onChange={e=>editRow(i,{documentNo:e.target.value})}/>
              </label>
              <label className="text-[11px]">Borç
                <input type="number" step="0.01" min="0" className={input} value={row.debit}
                  onChange={e=>editRow(i,{debit:num(e.target.value)})}/>
              </label>
              <label className="text-[11px]">Alacak
                <input type="number" step="0.01" min="0" className={input} value={row.credit}
                  onChange={e=>editRow(i,{credit:num(e.target.value)})}/>
              </label>
              <label className="text-[11px] sm:col-span-2 lg:col-span-3">Açıklama
                <input className={input} maxLength={500} value={row.description}
                  onChange={e=>editRow(i,{description:e.target.value})}/>
              </label>
            </div>
            {(row.kind==="sale"||row.kind==="purchase")&&<div className="mt-3 space-y-2">
              <h6 className="text-[11px] font-bold">Fatura Ürün Satırları</h6>
              {row.lines.map((line,j)=><div key={j} className="grid gap-1.5 rounded-lg bg-[#f4f7fb] p-2 sm:grid-cols-6">
                <label className="text-[10px] sm:col-span-3">Ürün
                  <input className={input} value={line.productName}
                    onChange={e=>editLine(i,j,{productName:e.target.value})}/>
                </label>
                <label className="text-[10px]">Adet
                  <input type="number" step="0.001" min="0.001" className={input} value={line.quantity}
                    onChange={e=>editLine(i,j,{quantity:num(e.target.value)})}/>
                </label>
                <label className="text-[10px]">Birim Fiyat
                  <input type="number" step="0.01" min="0" className={input} value={line.unitPrice}
                    onChange={e=>editLine(i,j,{unitPrice:num(e.target.value)})}/>
                </label>
                <label className="text-[10px]">Satır Tutarı
                  <input type="number" step="0.01" min="0" className={input} value={line.lineTotal}
                    onChange={e=>editLine(i,j,{lineTotal:num(e.target.value)})}/>
                </label>
                <button type="button" className="text-xs font-bold text-rose-700 sm:col-span-6 sm:justify-self-end"
                  onClick={()=>removeLine(i,j)}>Hatalı ürün satırını kaldır</button>
              </div>)}
              <button type="button" onClick={()=>addLine(i)} disabled={row.lines.length>=500}
                className="rounded-lg border border-sky-200 px-3 py-2 text-xs font-bold text-sky-800 disabled:opacity-40">
                Eksik fatura ürün satırı ekle
              </button>
            </div>}
          </details>)}
        </div>
        <label className="flex cursor-pointer gap-2 rounded-xl border border-[#dce9f7] bg-[#f5faff] p-3 text-xs leading-5">
          <input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#165c94]"/>
          <span><strong>Kontrol ettim ve onaylıyorum.</strong> Tarihleri, borç/alacak tutarlarını,
            belge numaralarını ve fatura ürünlerini inceledim. Aktarılan tarihî kayıtların
            cari bakiyeyi etkileyeceğini biliyorum.</span>
        </label>
        <button type="button" onClick={()=>void importData()}
          disabled={busy||!confirmed||(preview.existingLedger.count>0&&!confirmExisting)||preview.duplicate||!selectedParty||String(preview.existingParty?.id)!==partyId||preview.identityConflict||(identityMismatch&&!confirmIdentityMismatch)||Boolean(summary?.mismatches.length)}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0e426c] p-3 text-sm font-bold text-white disabled:opacity-40">
          {busy?<Loader2 size={16} className="animate-spin"/>:<ShieldCheck size={17}/>}
          Onayla · {document?.entries.length||0} Hareketi ve {summary?.lineCount||0} Fatura Kalemini İçe Aktar
        </button>
      </>}
      {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{error}</p>}
      {success&&<p role="status" className="flex gap-2 rounded-xl bg-green-50 p-3 text-xs font-semibold text-green-800"><CheckCircle2 size={16}/>{success}</p>}
    </div>
  </div>;
}
