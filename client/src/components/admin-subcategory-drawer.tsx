import {SLIDER_BANNER_PURPOSE,MOBILE_SLIDER_BANNER_PURPOSE} from "@shared/b2b-slider-banner";
import { useState } from "react";
import { ChevronDown, ChevronUp, Image as ImageIcon, Plus, Tags, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

export type HomeSubcategory = {
  id: string;
  name: string;
  imageId: string;
  tags: string[];
  titleKeywords?: string[];
  bannerImageId?: string;
  mobileBannerImageId?: string;
};

const normalized = (value: string) => value.trim().replace(/\s+/g, " ");
const keyFor = (value: string) => normalized(value).toLocaleLowerCase("tr-TR");

export function AdminSubcategoryDrawer({
  category, subcategories, availableTags, onChange, uploading, setUploading, defaultOpen=false,
}: {
  category: string;
  subcategories: HomeSubcategory[];
  availableTags: string[];
  onChange: (updated: HomeSubcategory[]) => void;
  uploading: boolean;
  setUploading: (value: boolean) => void;
  defaultOpen?: boolean;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(defaultOpen);
  const [editing,setEditing]=useState<string|null>(null);
  const [newName, setNewName] = useState("");
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [titleDrafts, setTitleDrafts] = useState<Record<string, string>>({});

  function patch(id: string, change: Partial<HomeSubcategory>) {
    onChange(subcategories.map(item => item.id === id ? { ...item, ...change } : item));
  }

  function add() {
    const name = normalized(newName).slice(0, 80);
    if (!name) {
      toast({ title: "Alt kategori adını girin", variant: "destructive" });
      return;
    }
    if (subcategories.some(item => keyFor(item.name) === keyFor(name))) {
      toast({ title: "Bu alt kategori zaten mevcut", variant: "destructive" });
      return;
    }
    if (subcategories.length >= 24) return;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)))
      .map(value => value.toString(16).padStart(2, "0")).join("");
    onChange([...subcategories, { id, name, imageId: "", tags: [], titleKeywords: [] }]);
    setNewName("");
    setOpen(true);
    setEditing(id);
  }

  function updateTags(id: string, raw: string) {
    setTagDrafts(current => ({ ...current, [id]: raw }));
    const tags: string[] = [];
    const seen = new Set<string>();
    for (const item of raw.split(",")) {
      const tag = normalized(item).slice(0, 60);
      if (!tag || seen.has(keyFor(tag))) continue;
      seen.add(keyFor(tag));
      tags.push(tag);
      if (tags.length === 30) break;
    }
    patch(id, { tags });
  }

  function updateTitleKeywords(id: string, raw: string) {
    setTitleDrafts(current => ({ ...current, [id]: raw }));
    const terms: string[] = [];
    const seen = new Set<string>();
    for (const value of raw.split(",")) {
      const phrase = normalized(value).slice(0, 80);
      if (!phrase || seen.has(keyFor(phrase))) continue;
      seen.add(keyFor(phrase));
      terms.push(phrase);
      if (terms.length >= 15) break;
    }
    patch(id, { titleKeywords: terms });
  }

  function toggleTag(item: HomeSubcategory, tag: string) {
    const isSelected = item.tags.some(value => keyFor(value) === keyFor(tag));
    updateTags(item.id, [...item.tags.filter(value => keyFor(value) !== keyFor(tag)), ...(isSelected ? [] : [tag])].join(", "));
  }

  async function uploadImage(id: string, file: File, field:"imageId"|"bannerImageId"|"mobileBannerImageId"="imageId") {
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type) || file.size > 3 * 1024 * 1024) {
      toast({ title: "En fazla 3 MB PNG, JPG, WebP veya GIF yükleyin", variant: "destructive" });
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Görsel okunamadı"));
        reader.readAsDataURL(file);
      });
      const response = await fetch("/api/admin/homepage/media", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl, ...(field==="imageId"?{}:{purpose:field==="mobileBannerImageId"?MOBILE_SLIDER_BANNER_PURPOSE:SLIDER_BANNER_PURPOSE}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Görsel yüklenemedi");
      patch(id, { [field]: String(result.id) });
      toast({ title: "Görsel yüklendi", description: "Yayımlamak için Değişiklikleri Kaydet'e tıklayın." });
    } catch (error) {
      toast({ title: "Görsel yüklenemedi", description: error instanceof Error ? error.message : "Tekrar deneyin", variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-background">
      <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}
        aria-label={category + " alt kategorilerini " + (open ? "kapat" : "aç")}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold hover:bg-muted/50">
        <span className="flex items-center gap-2"><Tags className="h-4 w-4" /> Alt kategoriler <span className="rounded-md bg-muted px-2 py-0.5 text-xs">{subcategories.length}</span></span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>
      {open && <div className="space-y-4 border-t p-4">
        <p className="text-xs text-muted-foreground">Alt kategori görseli, ürün etiketi veya başlıkta aranacak ifadeyi tanımlayın. Ürün, etiketle ya da başlıktaki ifadeyle eşleşirse otomatik listelenir.</p>
        <div className="flex flex-wrap gap-2">
          <Input value={newName} onChange={event => setNewName(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); add(); } }}
            placeholder="Örn. Uydu Alıcıları" maxLength={80} className="min-w-0 flex-1" />
          <Button type="button" variant="outline" onClick={add} disabled={subcategories.length >= 24}>
            <Plus className="mr-1.5 h-4 w-4" /> Alt Kategori Ekle
          </Button>
        </div>
        {subcategories.length === 0 && <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">Henüz alt kategori eklenmedi.</p>}
        {subcategories.map((item, index) => (
          <section key={item.id} className="rounded-xl border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={editing===item.id} onClick={()=>setEditing(current=>current===item.id?null:item.id)}>{item.imageId?<img alt="" src={"/api/public/homepage/media/"+item.imageId} className="h-9 w-9 shrink-0 rounded border object-contain"/>:<ImageIcon className="h-6 w-6 shrink-0 text-muted-foreground"/>}<strong className="min-w-0 flex-1 break-words text-sm">{index+1}. {item.name}</strong><span className="text-xs text-muted-foreground">{item.bannerImageId||item.mobileBannerImageId?"Banner var":"Banner yok"}</span>{editing===item.id?<ChevronUp className="h-4 w-4"/>:<ChevronDown className="h-4 w-4"/>}</button>
              <Button type="button" size="sm" variant="ghost" className="text-destructive"
                onClick={() => {if(window.confirm(item.name+" alt kategorisi kaldırılsın mı?"))onChange(subcategories.filter(other => other.id !== item.id));}}>
                <Trash2 className="mr-1 h-4 w-4" /> Sil
              </Button>
            </div>
            {editing===item.id&&<div className="mt-3 space-y-3 border-t pt-3">
            <label className="block space-y-1 text-xs font-semibold">
              Alt kategori adı
              <Input value={item.name} maxLength={80} onChange={event => patch(item.id, { name: event.target.value })} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl border bg-white">
                {item.imageId
                  ? <img src={"/api/public/homepage/media/" + item.imageId} alt={item.name} className="h-full w-full object-contain" />
                  : <ImageIcon className="h-7 w-7 text-slate-400" />}
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex cursor-pointer items-center rounded-lg border bg-background px-3 py-2 text-xs font-semibold hover:bg-muted">
                  {uploading ? "Yükleniyor..." : item.imageId ? "Görseli Değiştir" : "Görsel Ekle"}
                  <input className="hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={uploading}
                    onChange={event => { const file = event.target.files?.[0]; if (file) void uploadImage(item.id, file); event.target.value = ""; }} />
                </label>
                {item.imageId && <Button type="button" size="sm" variant="ghost" onClick={() => patch(item.id, { imageId: "" })}>Görseli kaldır</Button>}
              </div>
            </div>
            <div className="rounded-xl border bg-background p-3 space-y-3">
              <h4 className="font-bold text-sm">Alt kategori üst bannerı</h4>
              <p className="text-xs text-muted-foreground">İlgili alt kategori sayfasının üstünde gösterilir. İki cihaz için ayrı görsel yükleyebilir veya tek görsel kullanabilirsiniz.</p>
              <div className="grid gap-3 md:grid-cols-2">{(["bannerImageId","mobileBannerImageId"] as const).map(field=>{
                const mobile=field==="mobileBannerImageId",image=item[field],label=mobile?"Mobil":"Masaüstü";
                return <div key={field} className="min-w-0 space-y-2 rounded-lg border p-3">
                  <p className="text-sm font-bold">{label} banner</p><p className="text-xs text-muted-foreground">{mobile?"1200 × 900 px":"1600 × 400 px"} · En fazla 3 MB</p>
                  <div className={"flex items-center justify-center overflow-hidden rounded-md border bg-muted "+(mobile?"aspect-[4/3] max-w-[240px]":"aspect-[4/1]")}>{image?<img alt={label+" banner önizleme"} src={"/api/public/homepage/media/"+image} className="h-full w-full object-contain"/>:<span className="text-xs text-muted-foreground">Görsel yok</span>}</div>
                  <div className="flex flex-wrap gap-2"><label className="relative inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-xs font-semibold">{image?"Bannerı Değiştir":"Banner Ekle"}<input aria-label={item.name+" "+label+" banner"} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" disabled={uploading} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void uploadImage(item.id,file,field);}}/></label>{image&&<Button type="button" size="sm" variant="ghost" onClick={()=>patch(item.id,{[field]:""})}>Kaldır</Button>}</div>
                </div>;
              })}</div>
            </div>
            <label className="block space-y-1 text-xs font-semibold">
              Ürün etiketleri (virgülle ayırın)
              <Input value={tagDrafts[item.id] ?? item.tags.join(", ")} onChange={event => updateTags(item.id, event.target.value)}
                onBlur={() => setTagDrafts(current => { const next = { ...current }; delete next[item.id]; return next; })}
                placeholder="Örn. uydu alıcısı, mini uydu" />
            </label>
            <label className="block space-y-1 text-xs font-semibold">
              Ürün başlığında geçen ifadeler (virgülle ayırın)
              <Input
                value={titleDrafts[item.id] ?? (item.titleKeywords || []).join(", ")}
                onChange={event => updateTitleKeywords(item.id, event.target.value)}
                onBlur={() => setTitleDrafts(current => { const next = { ...current }; delete next[item.id]; return next; })}
                placeholder="Örn. çelik cezve, çay makinesi"
              />
              <span className="block font-normal text-muted-foreground">
                Büyük/küçük harf fark etmez; başlığında bu ifade geçen tüm ürünler otomatik gelir.
              </span>
            </label>
            {availableTags.length > 0 && <div>
              <p className="mb-2 text-xs text-muted-foreground">Ürünlerde mevcut etiketler — eklemek veya kaldırmak için seçin</p>
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                {availableTags.map(tag => {
                  const selected = item.tags.some(value => keyFor(value) === keyFor(tag));
                  return <button key={tag} type="button" onClick={() => toggleTag(item, tag)}
                    aria-pressed={selected} className={"rounded-lg border px-2.5 py-1 text-xs transition-colors " +
                    (selected ? "border-slate-900 bg-slate-900 text-white" : "bg-background hover:bg-muted")}>{tag}</button>;
                })}
              </div>
            </div>}
            </div>}
          </section>
        ))}
      </div>}
    </div>
  );
}
