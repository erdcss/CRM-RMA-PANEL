import {useState} from "react";
import {useMutation} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";

export type TurmobAddress={type:string;city:string;district:string;address:string};
export type TurmobPreview={identityMatched:boolean;diagnostics?:{expectedField:string;resultCount:number;presentCount:number;validLengthCount:number;otherFieldCount:number;matchCount:number;resultFields?:string[];payloadKinds?:string[];reason:string};status:{code:string;description:string;state:string};record:null|{name:string;taxOffice:string;taxOfficeCode:string;activity:string;addresses:TurmobAddress[]}};
export type TurmobSelection={name:string;taxOffice:string;city:string;district:string;address:string};
export function TurmobPreviewCard({preview,onApply,disabled=false}:{preview:TurmobPreview;onApply?:(value:TurmobSelection)=>void;disabled?:boolean}){
  const [selected,setSelected]=useState("");
  const [reviewed,setReviewed]=useState(false);
  const record=preview.record;
  const address=selected!==""?record?.addresses[Number(selected)]:undefined;
  return <div className="space-y-3 rounded-xl border bg-card p-3 text-sm">
    <p className="font-semibold">{preview.identityMatched?"Kimlik numarası eşleşti":"Kimlik numarası tekil olarak eşleşmedi"}</p>
    <p className="text-xs text-muted-foreground">EDM durum kodu: {preview.status.code||"—"} · Durum: {preview.status.state||"—"} · {preview.status.description||"Açıklama yok"}</p>
    {!preview.identityMatched&&preview.diagnostics&&<div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
      <strong>{({no_result:"EDM geçerli bir mükellef kaydı döndürmedi.",unreadable_result:"EDM bir kayıt gönderdi ancak veri biçimi okunamadı.",missing_identity:"Beklenen kimlik alanı boş veya mevcut değil.",invalid_identity_format:"Dönen kimlik değeri beklenen uzunlukta değil.",different_identity:"EDM, sorgulanandan farklı bir kimlik numarası döndürdü.",multiple_matches:"Aynı kimlik için birden fazla sonuç döndü.",conflicting_identity:"Dönen kimlik alanları birbiriyle çelişiyor veya iç içe birden fazla kayıt bulunuyor."} as Record<string,string>)[preview.diagnostics.reason]||"Kimlik eşleşmesi doğrulanamadı."}</strong>
      <p>Beklenen alan: {preview.diagnostics.expectedField.toUpperCase()} · Sonuç: {preview.diagnostics.resultCount} · Dolu alan: {preview.diagnostics.presentCount} · Geçerli uzunluk: {preview.diagnostics.validLengthCount} · Diğer kimlik alanı: {preview.diagnostics.otherFieldCount} · Tam eşleşme: {preview.diagnostics.matchCount}</p>
      <p>Kimlik doğrulanmadan firma bilgileri aktarılmaz. Sorgu başarısı tek başına vergi doğrulaması değildir.</p>
      {(preview.diagnostics.resultFields?.length||preview.diagnostics.payloadKinds?.length)?<details><summary className="cursor-pointer">Teknik alan bilgileri (değer içermez)</summary><p className="mt-1 break-words">Biçim: {preview.diagnostics.payloadKinds?.join(", ")||"—"}</p><p className="break-words">Alanlar: {preview.diagnostics.resultFields?.join(", ")||"—"}</p></details>:null}
    </div>}
    <p className="text-xs text-amber-700 dark:text-amber-300">Bu ön izleme otomatik mükellefiyet onayı değildir. Durum kodları ve bilgileri kontrol edin.</p>
    {record&&<><dl className="grid gap-2 sm:grid-cols-2">{[["Resmi unvan / ad soyad",record.name],["Vergi dairesi",record.taxOffice],["Vergi dairesi kodu",record.taxOfficeCode],["Faal / terk durumu",record.activity]].map(([label,value])=><div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value||"—"}</dd></div>)}</dl>
    {record.addresses.length>0&&<div className="space-y-2"><p className="font-medium">Kayıtlı adresler</p>{record.addresses.map((a,i)=><label key={i} className="flex items-start gap-2 rounded-lg border p-2"><input type="radio" name="turmob-address" checked={selected===String(i)} disabled={disabled} onChange={()=>{setSelected(String(i));setReviewed(false);}}/><span><strong>{a.type||"Adres "+(i+1)}</strong><span className="block text-xs">{[a.address,a.district,a.city].filter(Boolean).join(" / ")}</span></span></label>)}</div>}
    {onApply&&<><label className="flex items-start gap-2"><input type="checkbox" checked={reviewed} disabled={disabled} onChange={e=>setReviewed(e.target.checked)}/> Dönen bilgileri ve durum kodunu kontrol ettim; seçilen bilgileri forma aktarmayı onaylıyorum.</label><Button type="button" size="sm" disabled={disabled||!reviewed||!preview.identityMatched||(!record.name&&!record.taxOffice&&!address)} onClick={()=>{onApply({name:record.name,taxOffice:record.taxOffice,city:address?.city||"",district:address?.district||"",address:address?.address||""});setReviewed(false);}}>Bilgileri forma aktar</Button><p className="text-xs text-muted-foreground">Boş alanlar mevcut bilgileri silmez. Kaydetme ve başvuru onayı ayrı işlemlerdir.</p></>}
    </>}
  </div>;
}
export function EdmTurmobLookup({taxId,onApply,disabled=false}:{taxId:string;onApply?:(value:TurmobSelection)=>void;disabled?:boolean}){
  // Remount the control when the identity changes so old results cannot be applied.
  return <LookupForId key={taxId} taxId={taxId} onApply={onApply} disabled={disabled}/>;
}
function LookupForId({taxId,onApply,disabled}:{taxId:string;onApply?:(value:TurmobSelection)=>void;disabled:boolean}){
  const lookup=useMutation({mutationFn:async()=>{
    const r=await fetch("/api/admin/edm/turmob/lookup",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({taxId,expectedMode:"production",confirmed:true})});
    const result=await r.json();if(!r.ok)throw Error(result.error||"TÜRMOB sorgusu başarısız.");
    if(result.mode!=="production"||result.taxId!==taxId||!result.preview)throw Error("Sorgu yanıtının kimliği doğrulanamadı.");
    return result.preview as TurmobPreview;
  }});
  return <div className="space-y-2">
    <Button type="button" variant="outline" size="sm" disabled={disabled||lookup.isPending||!/^\d{10,11}$/.test(taxId)||lookup.data?.identityMatched===true} onClick={()=>{if(window.confirm("Aynı numaraya ait son sorgu 5 dakika içinde ücretsiz önbellekten döner. Yeni sorguda 1 kontör düşebilir. Devam edilsin mi?"))lookup.mutate();}}>{lookup.isPending?"Sorgulanıyor…":lookup.data?.identityMatched?"TÜRMOB sonucu alındı":lookup.data||lookup.isError?"Sonucu yeniden göster / sorgula":"TÜRMOB firma sorgula (1 kontör)"}</Button>
    {lookup.data&&!lookup.data.identityMatched&&<p className="text-xs text-muted-foreground">Aynı sorgu 5 dakika içinde önbellekten gösterilir; sonrasında yeni sorgu 1 kontör harcayabilir.</p>}
    {lookup.isError&&<div role="alert" className="space-y-1"><p className="text-sm text-destructive">{lookup.error.message}</p><p className="text-xs text-muted-foreground">Hata kodunu destek ekibine iletin. Aynı ücretli çağrı 5 dakika içinde yeniden gönderilmez.</p></div>}
    {lookup.data&&<TurmobPreviewCard preview={lookup.data} onApply={onApply} disabled={disabled}/>}
  </div>;
}


