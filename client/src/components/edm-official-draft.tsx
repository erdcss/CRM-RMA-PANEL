import {useState} from "react";
import {useMutation,useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Card,CardHeader,CardTitle,CardContent} from "@/components/ui/card";

const emptyRecipient={name:"",taxId:"",taxOffice:"",city:"",district:"",address:""};
const emptyLine={name:"",quantity:"1",price:"",vat:"20"};
const money=(minor:number)=> (minor/100).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const field="w-full rounded-md border bg-background p-2 text-sm";
async function request(path:string,body?:unknown){
  const res=await fetch(path,{credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
  const data=await res.json();if(!res.ok)throw Error(data.error||"İşlem tamamlanamadı.");return data;
}
export function EdmOfficialDraft({mode,configured}:{mode:"test"|"production";configured:boolean}){
  const [recipient,setRecipient]=useState(emptyRecipient);
  const [profile,setProfile]=useState("EARSIVFATURA");
  const lookup=useMutation<{mode:"test"|"production";taxId:string;mailboxes:{alias:string;title:string}[]},Error,string>({mutationFn:taxId=>request("/api/admin/edm/check-user",{taxId,expectedMode:mode})});
  const [lines,setLines]=useState([{...emptyLine}]);
  const [note,setNote]=useState("");
  const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
  const drafts=useQuery<{rows:{id:string;recipient:string;profile:string;total_minor:string;created_at:string}[]}>({queryKey:["/api/admin/edm/drafts",mode],queryFn:()=>request("/api/admin/edm/drafts"),retry:false});
  const save=useMutation({mutationFn:()=>request("/api/admin/edm/drafts",{requestId,mode,recipient,profile,note,lines:lines.map(l=>({name:l.name,quantity:Number(l.quantity),unitMinor:Math.round(Number(l.price)*100),vat:Number(l.vat)}))}),onSuccess:()=>{void drafts.refetch();setRequestId(crypto.randomUUID());setRecipient({...emptyRecipient});setLines([{...emptyLine}]);setNote("");}});
  const net=lines.reduce((s,l)=>s+(Number(l.quantity)||0)*Math.round((Number(l.price)||0)*100),0);
  const tax=lines.reduce((s,l)=>s+Math.round((Number(l.quantity)||0)*Math.round((Number(l.price)||0)*100)*(Number(l.vat)||0)/100),0);
  const updateLine=(i:number,key:keyof typeof emptyLine,v:string)=>setLines(old=>old.map((l,j)=>i===j?{...l,[key]:v}:l));
  return <Card><CardHeader><CardTitle>Yeni resmi satış faturası — hazırlık</CardTitle><p className="text-sm text-muted-foreground">Taslak Çalışkan sistemine kaydedilir. EDM/GİB gönderimi, cari ve stok kaydı oluşturulmaz. Mükellef sorgusu seçili EDM ortamında yapılır; sonuç gönderim onayı değildir.</p></CardHeader><CardContent className="space-y-4">
  <form className="space-y-4" onSubmit={e=>{e.preventDefault();if(!save.isPending)save.mutate();}}>
  <fieldset disabled={save.isPending} className="space-y-4">
  <div className="grid gap-3 sm:grid-cols-2">{([["name","Alıcı unvanı"],["taxId","VKN / TCKN"],["taxOffice","Vergi dairesi"],["city","İl"],["district","İlçe"],["address","Adres"]] as const).map(([key,label])=><label key={key} className="text-sm">{label}<input className={field} required={key!=="taxOffice"} value={recipient[key]} onChange={e=>setRecipient(old=>({...old,[key]:e.target.value}))} pattern={key==="taxId"?"[0-9]{10,11}":undefined}/></label>)}
  <div className="space-y-2"><Button type="button" variant="outline" disabled={!configured||lookup.isPending||!/^\d{10,11}$/.test(recipient.taxId)} onClick={()=>lookup.mutate(recipient.taxId)}>Mükellef sorgula</Button>{lookup.isError&&<p role="alert" className="text-destructive text-sm">{lookup.error.message}</p>}{lookup.data?.taxId===recipient.taxId&&lookup.data?.mode===mode&&<div className="text-sm"><p>{lookup.data.mailboxes.length?"e-Fatura posta kutusu bulundu":"Aktif posta kutusu dönmedi; e-Arşiv uygunluğu ayrıca kontrol edilmeli."}</p>{lookup.data.mailboxes.map((m,i)=><div key={i}>{m.title} — {m.alias}</div>)}</div>}</div><label className="text-sm">Belge senaryosu (doğrulanacak)<select className={field} value={profile} onChange={e=>setProfile(e.target.value)}><option value="EARSIVFATURA">e-Arşiv</option><option value="TEMELFATURA">Temel e-Fatura</option><option value="TICARIFATURA">Ticari e-Fatura</option></select></label></div>
  <div className="space-y-2">{lines.map((l,i)=><div key={i} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]"><label className="text-sm">Mal / hizmet<input className={field} required value={l.name} onChange={e=>updateLine(i,"name",e.target.value)}/></label><label className="text-sm">Adet<input className={field} type="number" min="1" max="100000" step="1" required value={l.quantity} onChange={e=>updateLine(i,"quantity",e.target.value)}/></label><label className="text-sm">KDV hariç TL<input className={field} type="number" min="0.01" max="1000000" step="0.01" required value={l.price} onChange={e=>updateLine(i,"price",e.target.value)}/></label><label className="text-sm">KDV %<select className={field} value={l.vat} onChange={e=>updateLine(i,"vat",e.target.value)}>{[1,10,20].map(v=><option key={v}>{v}</option>)}</select></label><Button type="button" className="self-end" variant="outline" disabled={lines.length===1} onClick={()=>setLines(old=>old.filter((_,j)=>i!==j))}>Sil</Button></div>)}</div>
  <Button type="button" variant="outline" disabled={lines.length>=100} onClick={()=>setLines(old=>[...old,{...emptyLine}])}>+ Satır ekle</Button>
  <label className="block text-sm">Not<textarea className={field} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label>
  <div className="rounded-md border p-3 text-right text-sm space-y-1"><div>Matrah: {money(net)}</div><div>KDV: {money(tax)}</div><strong>Toplam: {money(net+tax)}</strong></div>
  <Button type="submit" disabled={save.isPending}>{save.isPending?"Kaydediliyor...":"Fatura taslağını kaydet"}</Button>
  </fieldset></form>
  {save.isError&&<p role="alert" className="text-destructive text-sm">{save.error.message}</p>}{save.isSuccess&&<p role="status" className="text-sm">Taslak kaydedildi. Resmi belge gönderilmedi.</p>}
  <h3 className="font-semibold">Kaydedilen yerel taslaklar (son 100) — {mode==="test"?"TEST":"CANLI"}</h3>
  {drafts.isError&&<p className="text-destructive text-sm">{drafts.error.message}</p>}
  <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{["Alıcı","Senaryo","Tutar","Durum","Tarih"].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead><tbody>{drafts.data?.rows.map(r=><tr key={r.id} className="border-t"><td className="p-2">{r.recipient}</td><td className="p-2">{r.profile}</td><td className="p-2">{money(Number(r.total_minor))}</td><td className="p-2">Yerel taslak</td><td className="p-2">{new Date(r.created_at).toLocaleString("tr-TR")}</td></tr>)}</tbody></table></div>
  </CardContent></Card>;
}
