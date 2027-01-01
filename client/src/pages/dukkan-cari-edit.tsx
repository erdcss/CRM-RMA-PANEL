import {DukkanMoneyInput} from "@/components/dukkan-money-input";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useLocation } from "wouter";
import {backOr} from "@/lib/navigation-history";
import { ArrowLeft, Building2, CheckCircle2, ClipboardList, CreditCard, FileText, Pencil, Save, ShieldCheck, Truck, Users, Plus, Trash2 } from "lucide-react";

type CariType = "customer" | "supplier" | "both";
type Cari = {
  id: string | number;
  name: string;
  type: CariType;
  source_cari_no: string | null;
  account_code: string | null;
  city: string | null;
  tax_number: string | null;
  phone: string | null;
  email: string | null;
  special_code: string | null;
  account_kind?: "buyer" | "seller" | "both" | null;
  contact_primary?: string | null;
  contact_secondary?: string | null;
  phone_secondary?: string | null;
  fax_number?: string | null;
  mobile_number?: string | null;
  address?: string | null;
  district?: string | null;
  shipping_city?: string | null;
  shipping_district?: string | null;
  shipping_address?: string | null;
  tax_office?: string | null;
  special_code_2?: string | null;
  special_code_3?: string | null;
  notes?: string | null;
  balance: string | number;
  last_transaction_at?: string | null;
  recent_movements?: Array<{
    id: string | number;
    debit: string | number;
    credit: string | number;
    description: string | null;
    created_at: string;
    document_date?:string;
    editable?:boolean;
    edit_token?:string;
    payment_direction?:string|null;
    archived_kind?:string|null;
    invoice_ref?:string|null;
    invoice_kind?:string|null;
    invoice_no?:string|null;
  }>;
};
import {EdmTurmobLookup} from "@/components/edm-turmob-lookup";
type Movement=NonNullable<Cari["recent_movements"]>[number];
type MovementForm={date:string;description:string;debit:string;credit:string;reason:string};
type CariForm = {
  name: string; type: CariType; sourceCariNo: string;
  accountCode: string; city: string; taxNumber: string;
  phone: string; email: string; specialCode: string;
  accountKind: "buyer" | "seller" | "both" | "";
  contactPrimary: string; contactSecondary: string;
  phoneSecondary: string; faxNumber: string; mobileNumber: string;
  address: string; district: string; taxOffice: string;
  shippingCity: string; shippingDistrict: string; shippingAddress: string;
  specialCode2: string; specialCode3: string; notes: string;
};
const empty:CariForm = {
  name:"",type:"customer",sourceCariNo:"",accountCode:"",city:"",
  taxNumber:"",phone:"",email:"",specialCode:"",
  accountKind:"",contactPrimary:"",contactSecondary:"",
  phoneSecondary:"",faxNumber:"",mobileNumber:"",
  address:"",district:"",taxOffice:"",shippingCity:"",shippingDistrict:"",shippingAddress:"",specialCode2:"",specialCode3:"",notes:""
};
const splitEmails=(value:unknown):string[]=>String(value??"").split(/[;,\s]+/).map(x=>x.trim()).filter(Boolean);
const fieldClass="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-[#172945] outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100";
const currency=(value:unknown)=>Number(value||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
async function request(path:string,options?:RequestInit){
  const response=await fetch(path,{
    credentials:"include",cache:"no-store",...options,
    headers:{"Content-Type":"application/json",...(options?.headers||{})}
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"İşlem tamamlanamadı.");
  return data;
}

export default function DukkanCariEdit({id}:{id:string}){
  const [,navigate]=useLocation();
  const query=new URLSearchParams(window.location.search);
  const storeId=query.get("storeId")||"";
  const origin=query.get("from")==="suppliers"?"suppliers":"parties";
  const isNew=id==="new";
  const [cari,setCari]=useState<Cari|null>(null);
  const [form,setForm]=useState<CariForm>({...empty,type:origin==="suppliers"?"supplier":"customer"});
  const [emails,setEmails]=useState<string[]>([]);
  const changeEmails=(next:string[])=>{setEmails(next);setSaved(false);};
  const [loading,setLoading]=useState(!isNew);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState(false);
  const [movement,setMovement]=useState<Movement|null>(null);
  const [movementForm,setMovementForm]=useState<MovementForm>({date:"",description:"",debit:"0",credit:"0",reason:""});
  const [movementBusy,setMovementBusy]=useState(false);
  const [movementError,setMovementError]=useState("");
  const [movementNotice,setMovementNotice]=useState("");
  const path="/api/dukkan/stores/"+encodeURIComponent(storeId)+"/parties/"+encodeURIComponent(id);
  const edit=(key:keyof CariForm,value:string)=>{setForm(old=>({...old,[key]:value}));setSaved(false);};

  useEffect(()=>{
    if(!isNew)return;
    try{
      const raw=sessionStorage.getItem("dukkan:new-cari-ai-draft");
      if(!raw)return;
      sessionStorage.removeItem("dukkan:new-cari-ai-draft");
      const saved=JSON.parse(raw);
      if(saved.storeId!==storeId||!saved.profile)return;
      const data=saved.profile as Record<string,unknown>;
      const next={...empty,type:origin==="suppliers"?"supplier" as const:"customer" as const};
      const keys=(Object.keys(next) as Array<keyof CariForm>);
      for(const key of keys){
        if(typeof data[key]==="string"&&key!=="type")
          (next as Record<string,string>)[key]=String(data[key]).slice(0,key==="notes"?8000:(key==="address"||key==="shippingAddress")?1000:key==="email"?2600:200);
      }
      setForm(next);
      setEmails(splitEmails(next.email));
      setError("");
    }catch{/* Ignore malformed browser-side draft data. */}
  },[isNew,storeId,origin]);
  const goBack=()=>{
    const target=origin;
    const route="/dukkan?tab="+target+"&storeId="+encodeURIComponent(storeId);
    try{
      const previous=JSON.parse(sessionStorage.getItem("dukkan:last-cari-list")||"null");
      if(previous?.storeId===storeId&&previous?.section===target){
        sessionStorage.setItem("dukkan:return-to-cari","1");
      }else{
        sessionStorage.removeItem("dukkan:return-to-cari");
        sessionStorage.removeItem("dukkan:restore-cari-scroll");
      }
    }catch{ /* navigation works without session storage */ }
    backOr(()=>navigate(route,{replace:true}));
  };

  useEffect(()=>{
    let live=true;
    if(isNew){
      setLoading(false);
      return;
    }
    if(!storeId||!Number.isSafeInteger(Number(id))||Number(id)<1){
      setError("Cari hesap veya mağaza kimliği geçersiz.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    void request(path)
      .then((item:Cari)=>{
        if(!live)return;
        setCari(item);
        setEmails(splitEmails(item.email));
        setForm({
          name:String(item.name||""),
          type:item.type||"customer",
          sourceCariNo:String(item.source_cari_no||""),
          accountCode:String(item.account_code||""),
          city:String(item.city||""),
          taxNumber:String(item.tax_number||""),
          phone:String(item.phone||""),
          email:String(item.email||""),
          specialCode:String(item.special_code||""),
          accountKind:item.account_kind||"",
          contactPrimary:String(item.contact_primary||""),
          contactSecondary:String(item.contact_secondary||""),
          phoneSecondary:String(item.phone_secondary||""),
          faxNumber:String(item.fax_number||""),
          mobileNumber:String(item.mobile_number||""),
          address:String(item.address||""),
          district:String(item.district||""),
          shippingCity:String(item.shipping_city||""),shippingDistrict:String(item.shipping_district||""),shippingAddress:String(item.shipping_address||""),
          taxOffice:String(item.tax_office||""),
          specialCode2:String(item.special_code_2||""),
          specialCode3:String(item.special_code_3||""),
          notes:String(item.notes||"")
        });
      })
      .catch((reason:Error)=>{if(live)setError(reason.message);})
      .finally(()=>{if(live)setLoading(false);});
    return()=>{live=false;};
  },[path,id,storeId,isNew]);

  const submit=async(event:FormEvent)=>{
    event.preventDefault();
    if((!isNew&&!cari)||saving)return;
    const addresses=emails.map(v=>v.trim()).filter(Boolean);
    if(addresses.length>10){setError("En fazla 10 e-posta adresi ekleyebilirsiniz.");return;}
    if(new Set(addresses.map(v=>v.toLowerCase())).size!==addresses.length){setError("Aynı e-posta adresini birden fazla kez eklemeyin.");return;}
    setSaving(true);setError("");setSaved(false);
    try{
      const updated=await request(isNew?"/api/dukkan/stores/"+encodeURIComponent(storeId)+"/parties":path,
        {method:isNew?"POST":"PATCH",body:JSON.stringify({...form,email:addresses.join(", ")})});
      if(isNew){
        navigate("/dukkan/cariler/"+encodeURIComponent(String(updated.id))+
          "?storeId="+encodeURIComponent(storeId)+"&from="+origin);
        return;
      }
      setCari(old=>old?{...old,...updated}:null);
      setForm(old=>({...old,sourceCariNo:String(updated.source_cari_no||""),accountCode:String(updated.account_code||"")}));
      setEmails(splitEmails(updated.email??addresses.join(", ")));
      setSaved(true);
      // The account's financial ledger is not part of this profile form.
    }catch(reason){setError((reason as Error).message);}
    finally{setSaving(false);}
  };

  const openMovement=(item:Movement)=>{
    setMovement(item);setMovementError("");setMovementNotice("");
    setMovementForm({date:item.document_date||String(item.created_at).slice(0,10),description:item.description||"",debit:String(item.debit),credit:String(item.credit),reason:""});
  };
  const saveMovement=async(event:FormEvent)=>{
    event.preventDefault();if(!movement||movementBusy||!movement.edit_token)return;
    const debit=Number(movementForm.debit),credit=Number(movementForm.credit);
    if(!Number.isFinite(debit)||!Number.isFinite(credit)||debit<0||credit<0||debit>0&&credit>0){setMovementError("Yalnız bir borç veya alacak tutarı girin.");return;}
    if(!window.confirm("Cari hareket değişikliği ve buna bağlı bakiye güncellemesi onaylansın mı?"))return;
    setMovementBusy(true);setMovementError("");
    try{await request(path+"/movements/"+encodeURIComponent(String(movement.id)),{method:"PATCH",body:JSON.stringify({...movementForm,debit,credit,token:movement.edit_token})});setMovement(null);setMovementNotice("Cari hareket güncellendi.");try{const updated=await request(path);setCari(updated);}catch{setMovementNotice("Hareket kaydedildi. Güncel bakiyeyi görmek için sayfayı yenileyin.");}}
    catch(e){setMovementError((e as Error).message);}finally{setMovementBusy(false);}
  };
  const deleteMovement=async(item:Movement)=>{
    if(movementBusy||!item.edit_token)return;
    const value=Number(item.debit)||Number(item.credit),side=Number(item.debit)>0?"borç":"alacak";
    if(!window.confirm("Bu cari hareket silinsin mi?\n\n"+(item.description||"Cari hareket")+"\n"+currency(value)+" "+side+"\n\nCari bakiyesi değişir. Bağlı tahsilat/ödeme ve banka hareketi varsa birlikte silinir. Bu işlem geri alınamaz."))return;
    setMovementBusy(true);setMovementError("");setMovementNotice("");
    try{
      await request(path+"/movements/"+encodeURIComponent(String(item.id)),{method:"DELETE",body:JSON.stringify({token:item.edit_token,reason:movement?.id===item.id?movementForm.reason:""})});
      setMovement(null);setMovementNotice("Cari hareket silindi.");
      try{setCari(await request(path));}catch{setMovementNotice("Hareket silindi. Güncel bakiyeyi görmek için sayfayı yenileyin.");}
    }catch(e){setMovementError((e as Error).message);}finally{setMovementBusy(false);}
  };
  const input=(key:keyof CariForm,label:string,required=false):ReactNode=>
    <label key={key} className="block min-w-0">
      <span className="mb-1.5 block text-xs font-bold text-slate-600">{label}</span>
      <input className={fieldClass} required={required} value={form[key]}
        maxLength={key==="name"||key==="contactPrimary"||key==="contactSecondary"?180:
          key==="accountCode"||key==="sourceCariNo"?80:key==="email"?2600:key==="specialCode"||key==="specialCode2"||key==="specialCode3"?200:
          ["phone","phoneSecondary","faxNumber","mobileNumber"].includes(key)?50:120}
        type={["phone","phoneSecondary","faxNumber","mobileNumber"].includes(key)?"tel":"text"} placeholder={key==="email"?"Birden fazla adresi virgülle ayırın":(key==="accountCode"||key==="sourceCariNo")?"Kaydedildiğinde otomatik oluşturulur":undefined}
        onChange={event=>edit(key,event.target.value)}/>
    </label>;

  return <main className="h-full min-h-0 overflow-y-auto bg-[#f3f7fc] text-[#142b4e]">
    <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-8 sm:py-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={goBack} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#17385f] shadow-sm hover:bg-slate-50">
          <ArrowLeft size={19}/> {cari?.type==="supplier"?"Tedarikçi Firmalara Dön":"Cari Hesaplara Dön"}
        </button>
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500">
          <ShieldCheck size={17}/> Çalışkan Dükkan · Cari Yönetimi
        </span>
      </div>

      <section className="mb-5 rounded-[24px] border border-[#dce6f3] bg-white px-5 py-6 shadow-sm sm:px-8">
        <div className="flex flex-wrap items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[#eaf4ff] text-[#215b92]">
            {cari?.type==="supplier"?<Truck size={26}/>:<Building2 size={26}/>}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold uppercase tracking-wider text-sky-700">Cari Hesap Kartı</p>
            <h1 className="mt-1 break-words text-xl font-black sm:text-2xl">{isNew?"Yeni Cari Hesap Oluştur":cari?.name||"Cari hesap bilgileri"}</h1>
            <p className="mt-1 text-xs text-slate-500">
              {isNew?"Cari No ve Hesap Kodu kaydedildiğinde otomatik oluşturulur.":"Cari No: "+(cari?.source_cari_no||"—")+" · Hesap Kodu: "+(cari?.account_code||"—")}
            </p>
          </div>
          {cari&&<div className="min-w-[190px] rounded-2xl border border-slate-100 bg-[#f7faff] px-5 py-3 text-right">
            <p className="text-xs font-semibold text-slate-500">Güncel Cari Bakiye</p>
            <p className={"mt-1 text-lg font-black tabular-nums "+(Number(cari.balance)<0?"text-emerald-700":"text-[#122a51]")}>
              {currency(Math.abs(Number(cari.balance||0)))}
            </p>
            <p className="text-xs text-slate-500">{Number(cari.balance)>0?"Borç":Number(cari.balance)<0?"Alacak":"Bakiye yok"}</p>
          </div>}
        </div>
      </section>

      {error&&<div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</div>}
      {saved&&<div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
        <CheckCircle2 size={18}/> Cari hesap bilgileri kaydedildi.
      </div>}
      {loading?<div className="rounded-2xl bg-white p-10 text-center text-slate-500">Cari hesap bilgileri yükleniyor…</div>:(cari||isNew)?(
        <div className="space-y-5">
          <form onSubmit={submit} className="rounded-[24px] border border-[#dce6f3] bg-white p-5 shadow-sm sm:p-7">
            <div className="mb-5">
              <h2 className="text-base font-black">{isNew?"Yeni Cari Hesap Bilgileri":"Cari Bilgilerini Düzenle"}</h2>
              <p className="mt-1 text-xs text-slate-500">Kimlik ve iletişim bilgilerini güncelleyebilirsiniz. Borç/alacak bakiyesi bu alandan değiştirilemez.</p>
            </div>
            <div className="space-y-7">
              <section>
                <h3 className="mb-3 border-b border-slate-100 pb-2 text-sm font-black text-[#20416f]">Genel ve Hesap Bilgileri</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {input("accountCode","Hesap Kodu")}
                  <label className="block min-w-0">
                    <span className="mb-1.5 block text-xs font-bold text-slate-600">Hesap Tipi</span>
                    <select className={fieldClass} value={form.accountKind} onChange={event=>edit("accountKind",event.target.value)}>
                      <option value="">Belirtilmedi</option>
                      <option value="buyer">Alıcı</option>
                      <option value="seller">Satıcı</option>
                      <option value="both">Alıcı / Satıcı</option>
                    </select>
                    <span className="mt-1 block text-[11px] text-slate-500">Hesap tipi, müşteri ve tedarikçi listelerini değiştirmez.</span>
                  </label>
                  {input("name","Ünvan / Firma - Kişi Adı",true)}
                  {input("sourceCariNo","Cari No")}
                  {input("specialCode","Özel Kod")}
                  {input("specialCode2","Özel Kodlar 2")}
                  {input("specialCode3","Özel Kodlar 3")}
                </div>
              </section>
              <section>
                <h3 className="mb-3 border-b border-slate-100 pb-2 text-sm font-black text-[#20416f]">İlgili Kişiler ve İletişim</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {input("contactPrimary","Birinci İlgili")}
                  {input("contactSecondary","İkinci İlgili")}
                  {input("phone","Telefon 1")}
                  {input("phoneSecondary","Telefon 2")}
                  {input("faxNumber","Fax No")}
                  {input("mobileNumber","GSM No")}
                  <div className="min-w-0 sm:col-span-2 lg:col-span-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-slate-600">E-posta adresleri ({emails.length}/10)</span><button type="button" disabled={saving||emails.length>=10} onClick={()=>changeEmails([...emails,""])} className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 disabled:opacity-40"><Plus size={15}/> E-posta Ekle</button></div>
                    {emails.length===0&&<p className="text-xs text-slate-500">Kayıtlı e-posta adresi yok. E-posta Ekle ile yeni adres ekleyin.</p>}
                    <div className="max-w-2xl space-y-2">{emails.map((address,index)=><div key={index} className="flex items-center gap-2"><input className={fieldClass} type="email" autoComplete="off" maxLength={254} aria-label={`E-posta adresi ${index+1}`} placeholder="ornek@firma.com" value={address} disabled={saving} onChange={event=>changeEmails(emails.map((v,i)=>i===index?event.target.value:v))}/><button type="button" disabled={saving} aria-label={`E-posta adresi ${index+1} kaldır`} onClick={()=>changeEmails(emails.filter((_,i)=>i!==index))} className="shrink-0 rounded-xl border border-red-100 bg-white p-3 text-red-600 hover:bg-red-50"><Trash2 size={17}/></button></div>)}</div>
                    <p className="mt-2 text-xs text-slate-500">Fatura gönderirken kayıtlı adreslerden birini, birkaçını veya tamamını seçebilirsiniz.</p>
                  </div>
                </div>
              </section>
              <section>
                <h3 className="mb-3 border-b border-slate-100 pb-2 text-sm font-black text-[#20416f]">Fatura Adresi ve Vergi Bilgileri</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {input("city","İl")}
                  {input("district","İlçesi")}
                  {input("taxOffice","Vergi Dairesi")}
                  {input("taxNumber","Vergi No")}
                </div>
                <div className="mt-3"><EdmTurmobLookup taxId={form.taxNumber.trim()} disabled={saving} onApply={v=>{setForm(old=>({...old,name:v.name||old.name,taxOffice:v.taxOffice||old.taxOffice,city:v.city||old.city,district:v.district||old.district,address:v.address||old.address}));setSaved(false);}}/></div>
                <label className="mt-4 block">
                  <span className="mb-1.5 block text-xs font-bold text-slate-600">Fatura adresi</span>
                  <textarea className={fieldClass+" min-h-24 resize-y"} maxLength={1000}
                    value={form.address} onChange={event=>edit("address",event.target.value)}
                    placeholder="Cadde, sokak, bina numarası ve diğer adres bilgileri" />
                </label>
              </section>
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2"><h3 className="text-sm font-black text-[#20416f]">Sevk Adresi</h3><button type="button" disabled={saving} onClick={()=>{if((form.shippingAddress||form.shippingCity||form.shippingDistrict)&&!window.confirm("Mevcut sevk adresi fatura adresiyle değiştirilsin mi?"))return;setForm(old=>({...old,shippingCity:old.city,shippingDistrict:old.district,shippingAddress:old.address}));setSaved(false);}} className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800">Fatura adresiyle aynı</button></div>
                <p className="mb-3 text-xs text-slate-500">Sevk adresi faturadan bağımsız kaydedilir. Mevcut B2B siparişlerinin teslimat bilgileri değiştirilmez.</p>
                <div className="grid gap-4 sm:grid-cols-2">{input("shippingCity","İl")}{input("shippingDistrict","İlçe")}</div>
                <label className="mt-4 block"><span className="mb-1.5 block text-xs font-bold text-slate-600">Sevk adresi</span><textarea className={fieldClass+" min-h-24 resize-y"} maxLength={1000} value={form.shippingAddress} onChange={event=>edit("shippingAddress",event.target.value)} placeholder="Teslimat cadde, sokak ve bina bilgileri"/></label>
              </section>
              <section>
                <h3 className="mb-3 border-b border-slate-100 pb-2 text-sm font-black text-[#20416f]">Notlar</h3>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-bold text-slate-600">Cari Hesap Notları</span>
                  <textarea className={fieldClass+" min-h-36 resize-y"} maxLength={8000}
                    value={form.notes} onChange={event=>edit("notes",event.target.value)}
                    placeholder="Cari hesap hakkında notlarınızı yazabilirsiniz." />
                  <span className="mt-1 block text-right text-[11px] text-slate-500">{form.notes.length} / 8000</span>
                </label>
              </section>
            </div>
            {!isNew&&cari&&form.type!==cari.type&&<div className="mt-5 flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50 px-4 py-3 text-sm text-[#204e81]">
              <Users size={19} className="mt-0.5 shrink-0"/>
              Kaydedildiğinde bu hesap {form.type==="supplier"?"Tedarikçi Firmalar":"Cari Hesaplar"} listesinde görünecek. Mevcut cari hareketleri ve bakiyesi korunacak.
            </div>}
            <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-5">
              <button type="button" onClick={goBack} className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold hover:bg-slate-50">Geri Dön</button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-[#122a51] px-6 py-3 text-sm font-bold text-white hover:bg-[#1c4b83] disabled:opacity-50">
                <Save size={17}/> {saving?"Kaydediliyor…":isNew?"Cari Hesabı Oluştur":"Değişiklikleri Kaydet"}
              </button>
            </div>
          </form>

          {!isNew&&cari&&<section className="rounded-[24px] border border-[#dce6f3] bg-white p-5 shadow-sm sm:p-7">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <ClipboardList size={20} className="text-[#215b92]"/>
              <h2 className="text-base font-black">Son Cari Hareketleri</h2>
            </div>
            <p className="mb-4 text-xs text-slate-500">Son 20 hareket · Fatura bağlantılı hareketleri fatura üzerinden, diğer uygun hareketleri doğrudan düzenleyin veya silin.</p>
            {movementNotice&&<p role="status" className="mb-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{movementNotice}</p>}
            {movementError&&!movement&&<p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{movementError}</p>}
            {movement&&<form onSubmit={saveMovement} className="mb-4 space-y-3 rounded-2xl border border-sky-200 bg-[#f5f9ff] p-4"><h3 className="flex items-center gap-2 font-bold"><Pencil size={17}/> Cari Hareketi Düzenle</h3><div className="grid gap-3 sm:grid-cols-3">{([["date","Tarih","date"],["debit","Borç (TL)","number"],["credit","Alacak (TL)","number"]] as const).map(([k,label,type])=><label key={k} className="block text-xs font-bold">{label}{type==="number"?<DukkanMoneyInput required disabled={movementBusy||(k==="debit"&&(movement.payment_direction||movement.archived_kind)==="collection")||(k==="credit"&&(movement.payment_direction||movement.archived_kind)==="payment")} className={fieldClass+" mt-1"} value={movementForm[k]} onValueChange={v=>setMovementForm(old=>({...old,[k]:v}))}/>:<input type={type} required disabled={movementBusy} className={fieldClass+" mt-1"} value={movementForm[k]} onChange={e=>setMovementForm(old=>({...old,[k]:e.target.value}))}/>}</label>)}</div><label className="block text-xs font-bold">Açıklama<input required maxLength={500} className={fieldClass+" mt-1"} disabled={movementBusy} value={movementForm.description} onChange={e=>setMovementForm(old=>({...old,description:e.target.value}))}/></label><label className="block text-xs font-bold">Düzenleme nedeni (isteğe bağlı)<input placeholder="İsterseniz açıklama ekleyin" maxLength={500} className={fieldClass+" mt-1"} disabled={movementBusy} value={movementForm.reason} onChange={e=>setMovementForm(old=>({...old,reason:e.target.value}))}/></label><p className="text-sm">Öngörülen yeni bakiye: <strong>{currency(Number(cari.balance)+Number(movementForm.debit||0)-Number(movementForm.credit||0)-Number(movement.debit)+Number(movement.credit))}</strong></p><p className="text-xs text-slate-500">Değişiklik geçmişi saklanır. Bağlı ödeme ve banka hareketleri tutarlı şekilde güncellenir.</p>{movementError&&<p role="alert" className="text-sm text-red-700">{movementError}</p>}<div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={movementBusy||saving} onClick={()=>void deleteMovement(movement)} className="mr-auto inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700 disabled:opacity-40"><Trash2 size={16}/> Hareketi Sil</button><button type="button" disabled={movementBusy} onClick={()=>setMovement(null)} className="rounded-xl border bg-white px-4 py-2 text-sm font-bold">Vazgeç</button><button type="submit" disabled={movementBusy||saving} className="rounded-xl bg-[#122a51] px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{movementBusy?"Kaydediliyor...":"Hareketi Kaydet"}</button></div></form>}
            {cari.recent_movements?.length?<div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-sm">
                <thead className="bg-[#f0f5fc] text-xs font-bold text-[#58708d]">
                  <tr><th className="px-4 py-3">Tarih</th><th className="px-4 py-3">Açıklama</th><th className="px-4 py-3 text-right">Borç</th><th className="px-4 py-3 text-right">Alacak</th><th className="px-4 py-3 text-right">İşlem</th></tr>
                </thead>
                <tbody>{cari.recent_movements.map(item=><tr key={item.id} className="border-t border-[#edf1f7]">
                  <td className="whitespace-nowrap px-4 py-3">{item.document_date?item.document_date.split("-").reverse().join("."):new Date(item.created_at).toLocaleDateString("tr-TR")}</td>
                  <td className="px-4 py-3">{item.description||"Cari hareket"}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{currency(item.debit)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{currency(item.credit)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right"><div className="flex justify-end gap-2">{item.invoice_ref?<><button type="button" className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-[#174b83] transition hover:bg-sky-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500" aria-label={"Faturayı Gör"+(item.invoice_no?" · "+item.invoice_no:"")} onClick={()=>navigate("/dukkan/faturalar/"+encodeURIComponent(item.invoice_ref!)+ "?"+new URLSearchParams({storeId,mode:"view",from:String(item.invoice_kind||"").startsWith("purchase")?"purchases":"sales",cariId:id,cariFrom:origin}).toString())}><FileText size={15}/> Faturayı Gör</button><button type="button" className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-[#174b83] transition hover:bg-sky-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500" aria-label={"Faturayı Düzenle"+(item.invoice_no?" · "+item.invoice_no:"")} onClick={()=>navigate("/dukkan/faturalar/"+encodeURIComponent(item.invoice_ref!)+ "?"+new URLSearchParams({storeId,mode:"edit",from:String(item.invoice_kind||"").startsWith("purchase")?"purchases":"sales",cariId:id,cariFrom:origin}).toString())}><Pencil size={15}/> Düzenle</button></>:item.editable?<><button type="button" disabled={movementBusy||saving} onClick={()=>openMovement(item)} className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-[#174b83]"><Pencil size={15}/> Düzenle</button><button type="button" disabled={movementBusy||saving} onClick={()=>void deleteMovement(item)} className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:opacity-40"><Trash2 size={15}/> Sil</button></>:<span className="text-slate-400">—</span>}</div></td>
                </tr>)}</tbody>
              </table>
            </div>:<p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">Bu cari hesap için henüz hareket yok.</p>}
          </section>}
        </div>
      ):<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600">
        <CreditCard size={28} className="mx-auto mb-3 text-slate-400"/>
        Cari hesap görüntülenemiyor. Mağaza erişiminizi ve cari numarasını kontrol edin.
      </div>}
    </div>
  </main>;
}
