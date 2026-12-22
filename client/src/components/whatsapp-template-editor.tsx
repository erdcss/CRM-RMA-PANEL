import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {useCaliskanConfirm} from "@/components/caliskan-confirm";
import {TEMPLATE_PRESETS} from "@shared/whatsapp-template-presets";

type Form={header:string;body:string;footer:string;buttonText:string;buttonUrl:string;examples:string[]};
export type EditableTemplate={id:string;name:string;status:string;category:string;language:string;form:Form|null};
const empty:Form={header:"",body:"",footer:"",buttonText:"",buttonUrl:"",examples:[]};
const variableCount=(body:string)=>Math.min(10,Math.max(0,...Array.from(body.matchAll(/\{\{(\d{1,2})\}\}/g),m=>Number(m[1]))));

export function WhatsAppTemplateEditor({template,onClose,onSaved,submit}:{template:EditableTemplate|null;onClose:()=>void;onSaved:(message:string)=>void;submit:<T>(path:string,body?:unknown)=>Promise<T>}){
  const [form,setForm]=useState<Form>(template?.form||empty);
  const [name,setName]=useState(template?.name||"");
  const [category,setCategory]=useState(template?.category||"MARKETING");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const {confirm,confirmation}=useCaliskanConfirm();
  const count=variableCount(form.body);
  const examples=Array.from({length:count},(_,i)=>form.examples[i]||"");
  const set=(patch:Partial<Form>)=>setForm(old=>({...old,...patch}));
  async function save(){
    if(busy)return;
    const message=template?"Yeni metin Meta incelemesine gönderilecek. Onaylı bir şablon 24 saatte 1, 30 günde en fazla 10 kez düzenlenebilir. İnceleme sürerken şablon kullanılamayabilir.":"Şablon Meta incelemesine gönderilecek. Müşterilere mesaj gönderilmez.";
    if(!await confirm(message,template?"Şablonu güncelle":"Yeni şablon","Meta'ya gönder"))return;
    setBusy(true);setError("");
    try{
      const body={form:{...form,examples}};
      if(template)await submit("/templates/"+template.id,body);
      else await submit("/templates",{...body,name,category});
      onSaved("Şablon Meta incelemesine gönderildi. Durumu listeden takip edin.");
    }catch(e){setError(e instanceof Error?e.message:"Şablon kaydedilemedi");setBusy(false);}
  }
  const area="mt-1 w-full rounded-lg border bg-background p-3 text-sm";
  return <div className="rounded-2xl border bg-background p-5 space-y-4 shadow-sm">{confirmation}
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-bold break-all">{template?template.name:"Yeni şablon"}</h3><Button variant="outline" size="sm" disabled={busy} onClick={onClose}>Kapat</Button></div>
    {!template&&<div className="flex flex-wrap items-center gap-2 text-sm"><span>Hazır metin:</span>{TEMPLATE_PRESETS.map(p=><Button key={p.name} size="sm" variant="outline" disabled={busy} onClick={()=>{setName(p.name);setCategory(p.category);setForm(p.form);setError("");}}>{p.label}</Button>)}</div>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {!template&&<div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">Şablon adı<Input className="mt-1" value={name} maxLength={128} placeholder="caliskan_b2b_kampanya_v2" onChange={e=>setName(e.target.value.toLowerCase().replace(/[\s-]+/g,"_"))}/></label>
          <label className="block text-sm font-medium">Kategori<select className="mt-1 h-10 w-full rounded-md border bg-background px-3" value={category} onChange={e=>setCategory(e.target.value)}><option value="MARKETING">Pazarlama</option><option value="UTILITY">Bilgilendirme</option></select></label>
        </div>}
        <label className="block text-sm font-medium">Başlık (isteğe bağlı)<Input className="mt-1" value={form.header} maxLength={60} onChange={e=>set({header:e.target.value})}/></label>
        <label className="block text-sm font-medium">Mesaj metni<textarea className={area} rows={10} maxLength={1024} value={form.body} onChange={e=>set({body:e.target.value})}/><span className="flex justify-between gap-3 text-xs font-normal text-muted-foreground"><span>Her gönderimde değişecek yerlere {"{{1}}, {{2}}"} yazın.</span><span>{form.body.length}/1024</span></span></label>
        {examples.map((value,i)=><label key={i} className="block text-sm font-medium">{"{{"+(i+1)+"}}"} için örnek<Input className="mt-1" value={value} maxLength={200} onChange={e=>set({examples:examples.map((x,j)=>j===i?e.target.value:x)})}/></label>)}
        <label className="block text-sm font-medium">Alt bilgi (isteğe bağlı)<Input className="mt-1" value={form.footer} maxLength={60} onChange={e=>set({footer:e.target.value})}/></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">Buton yazısı<Input className="mt-1" value={form.buttonText} maxLength={25} onChange={e=>set({buttonText:e.target.value})}/></label>
          <label className="block text-sm font-medium">Buton bağlantısı<Input className="mt-1" value={form.buttonUrl} placeholder="https://b2b.ecalisgan.com" onChange={e=>set({buttonUrl:e.target.value})}/></label>
        </div>
        {error&&<p role="alert" className="rounded-xl border border-red-300 p-3 text-sm text-red-600 break-words">{error}</p>}
        <Button disabled={busy||!form.body.trim()||(!template&&!name)||examples.some(x=>!x.trim())} onClick={()=>void save()}>{busy?"Gönderiliyor":"Meta incelemesine gönder"}</Button>
      </fieldset>
      <aside className="self-start rounded-xl border bg-emerald-50 p-4 text-slate-900"><p className="mb-3 text-sm font-bold">Önizleme</p><div className="rounded-xl bg-white p-3 text-sm shadow-sm">{form.header&&<p className="mb-2 font-bold break-words">{form.header}</p>}<p className="whitespace-pre-wrap break-words">{form.body.replace(/\{\{(\d+)\}\}/g,(m,n)=>examples[Number(n)-1]||m)||"Mesaj metni"}</p>{form.footer&&<p className="mt-2 text-xs text-slate-500">{form.footer}</p>}{form.buttonText&&<p className="mt-3 border-t pt-2 text-center font-medium text-emerald-700">{form.buttonText}</p>}</div></aside>
    </div>
  </div>;
}
