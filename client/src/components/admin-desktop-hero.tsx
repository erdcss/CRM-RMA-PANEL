import { useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import {
  DEFAULT_HERO_GRADIENT, DESKTOP_HERO_HEIGHT, DESKTOP_HERO_MAX_BANNERS, DESKTOP_HERO_READY_IMAGE, DESKTOP_HERO_WIDTH,
  type DesktopHero, type DesktopHeroBanner, type HeroGradient,
} from "@shared/desktop-hero";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { campaignProductId, type CampaignProductOption } from "@/lib/campaign-product-picker";
import { uploadDesktopHeroBanner } from "@/lib/desktop-hero-upload";

type CategoryOption = { value: string; label: string };
const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x => x.toString(16).padStart(2, "0")).join("");

/** First problem that would publish a dead link, or null when everything can be saved. */
export function desktopHeroProblem(hero: DesktopHero): string | null {
  for (const [index, banner] of hero.banners.entries()) {
    const label = `Üst alan banner ${index + 1}: `;
    if (banner.linkType === "product" && !banner.productId) return label + "ürün seçin.";
    if (banner.linkType === "category" && !banner.category) return label + "kategori seçin.";
    if (banner.linkType === "url" && !/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(banner.externalUrl)) return label + "HTTPS ile başlayan bir adres yazın.";
  }
  return null;
}

function HeroPreview({ src, gradient, alt }: { src: string; gradient: HeroGradient; alt: string }) {
  return (
    <div className="relative aspect-[12/5] w-full overflow-hidden rounded-lg border"
      style={{ background: `linear-gradient(180deg,transparent 60%,${gradient.floor}),linear-gradient(90deg,${gradient.from},${gradient.to})` }}>
      <img src={src} alt={alt} className="absolute inset-0 h-full w-full object-contain" />
    </div>
  );
}

export function AdminDesktopHero({ value, onChange, products, categories, busy, onBusyChange }: {
  value: DesktopHero;
  onChange: (update: (current: DesktopHero) => DesktopHero) => void;
  products: CampaignProductOption[];
  categories: CategoryOption[];
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const { toast } = useToast();
  const [productSearch, setProductSearch] = useState<Record<string, string>>({});
  const full = value.banners.length >= DESKTOP_HERO_MAX_BANNERS;
  const patch = (id: string, change: Partial<DesktopHeroBanner>) => onChange(current => ({
    ...current, banners: current.banners.map(item => item.id === id ? { ...item, ...change } : item),
  }));
  const move = (index: number, step: -1 | 1) => onChange(current => {
    const banners = [...current.banners];
    [banners[index], banners[index + step]] = [banners[index + step], banners[index]];
    return { ...current, banners };
  });

  async function upload(file: Blob, target?: string, ready = false) {
    onBusyChange(true);
    try {
      const { backgroundRemoved, ...image } = await uploadDesktopHeroBanner(file);
      const change = ready ? { ...image, gradient: DEFAULT_HERO_GRADIENT } : image;
      if (target) patch(target, change);
      else onChange(current => ({
        ...current,
        banners: [...current.banners, {
          id: newId(), title: ready ? "Toptan alışverişin güvenilir adresi" : "", showButtons: ready,
          linkType: "none" as const, productId: null, pagePath: "", externalUrl: "", ...change,
        }].slice(0, DESKTOP_HERO_MAX_BANNERS),
      }));
      toast({
        title: "Banner hazır",
        description: (backgroundRemoved ? "Düz renk arka plan temizlendi. Önizlemeyi kontrol edin. " : "") + "Yayınlamak için değişiklikleri kaydedin.",
      });
    } catch (error) {
      toast({ title: "Banner eklenemedi", description: error instanceof Error ? error.message : "Tekrar deneyin.", variant: "destructive" });
    } finally {
      onBusyChange(false);
    }
  }
  async function addReadyBanner() {
    const response = await fetch(DESKTOP_HERO_READY_IMAGE).catch(() => null);
    if (!response?.ok) { toast({ title: "Hazır banner alınamadı", variant: "destructive" }); return; }
    await upload(await response.blob(), undefined, true);
  }
  const filePicker = (label: string, id?: string) => (
    <label className={"relative inline-flex min-h-10 items-center gap-2 overflow-clip rounded-lg border bg-background px-3 py-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-amber-500 " +
      (busy || (!id && full) ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-muted")}>
      <ImagePlus className="h-4 w-4" aria-hidden="true" />{busy ? "Hazırlanıyor…" : label}
      <input type="file" accept="image/png,image/webp,image/jpeg" disabled={busy || (!id && full)} aria-label={label}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file, id); }} />
    </label>
  );

  return (
    <div className="space-y-4 p-5" data-testid="admin-desktop-hero">
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="text-base font-extrabold">Banner boyutu: {DESKTOP_HERO_WIDTH} × {DESKTOP_HERO_HEIGHT} px (12:5)</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Arka plansız (şeffaf) PNG veya WebP yükleyin. Düz renk arka planlar otomatik temizlenir; en temiz sonuç şeffaf dosyayla alınır.</li>
          <li>Banner bu ölçüde alanı boydan boya, kırpılmadan kaplar.</li>
          <li>Arka plan gradyanı görselin baskın renginden otomatik oluşur. Yazılarda koyu renk kullanın.</li>
          <li>Önemli yazı ve ürünleri kenarlardan en az 100 px içeride tutun.</li>
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-muted/20 p-4">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <Switch checked={value.enabled} onCheckedChange={enabled => onChange(current => ({ ...current, enabled }))} />
          Masaüstünde göster
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <Switch checked={value.autoPlay} onCheckedChange={autoPlay => onChange(current => ({ ...current, autoPlay }))} />
          Otomatik geçiş
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          Süre (saniye)
          <Input type="number" min={2.5} max={15} step={0.5} className="w-24" disabled={!value.autoPlay}
            value={value.intervalMs / 1000}
            onChange={event => onChange(current => ({ ...current, intervalMs: Math.max(2500, Math.min(15000, Math.round(Number(event.target.value || 5) * 1000))) }))} />
        </label>
        <span className="text-xs text-muted-foreground">Geçişler animasyonludur. 2,5–15 saniye arasında ayarlanabilir.</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {filePicker("Banner Ekle")}
        {value.banners.length > 0 && <Button type="button" variant="outline" disabled={busy || full} onClick={() => void addReadyBanner()}>Hazır TOPTAN bannerını ekle</Button>}
        <span className="text-xs text-muted-foreground">{value.banners.length}/{DESKTOP_HERO_MAX_BANNERS} banner</span>
      </div>

      {!value.banners.length && (
        <div className="space-y-3 rounded-xl border border-dashed p-4">
          <p className="text-sm">Henüz banner eklemediniz. {value.enabled ? "Sitede bu hazır banner gösteriliyor." : "Üst alan kapalı."} İlk bannerınızı eklediğinizde onun yerini alır.</p>
          <div className="max-w-2xl"><HeroPreview src={DESKTOP_HERO_READY_IMAGE} gradient={DEFAULT_HERO_GRADIENT} alt="Hazır TOPTAN bannerı" /></div>
        </div>
      )}

      {value.banners.map((banner, index) => {
        const search = (productSearch[banner.id] || "").trim().toLocaleLowerCase("tr-TR");
        const selected = campaignProductId(banner.productId);
        return (
          <div key={banner.id} className="rounded-xl border p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <strong className="text-sm">Üst alan banner {index + 1}</strong>
              <div className="flex gap-1">
                <Button type="button" size="icon" variant="ghost" aria-label="Yukarı taşı" disabled={!index} onClick={() => move(index, -1)}><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="ghost" aria-label="Aşağı taşı" disabled={index === value.banners.length - 1} onClick={() => move(index, 1)}><ArrowDown className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="ghost" aria-label="Bannerı sil" onClick={() => onChange(current => ({ ...current, banners: current.banners.filter(item => item.id !== banner.id) }))}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <div className="space-y-2">
                <HeroPreview src={"/api/public/homepage/media/" + banner.imageId} gradient={banner.gradient} alt={banner.title || `Üst alan banner ${index + 1} önizlemesi`} />
                {filePicker("Görseli Değiştir", banner.id)}
              </div>
              <div className="space-y-3">
                <label className="block space-y-1 text-xs font-semibold">Banner açıklaması
                  <Input maxLength={120} placeholder="Örn. Kış kampanyası, soba koleksiyonu" value={banner.title} onChange={event => patch(banner.id, { title: event.target.value })} />
                  <span className="block font-normal text-muted-foreground">Sitede yazı olarak görünmez; ekran okuyucular ve arama motorları okur.</span>
                </label>
                <label className="flex items-start gap-2 text-xs font-semibold">
                  <Switch checked={banner.showButtons} onCheckedChange={showButtons => patch(banner.id, { showButtons })} />
                  <span>Sol altta “Ürünleri keşfet” ve “Flash fiyatlar” butonlarını göster</span>
                </label>
                <label className="block space-y-1 text-xs font-semibold">Tıklanınca
                  <select className={selectClass} value={banner.linkType}
                    onChange={event => patch(banner.id, { linkType: event.target.value as DesktopHeroBanner["linkType"], productId: null, pagePath: "", externalUrl: "", category: undefined, subcategoryId: undefined })}>
                    <option value="none">Bağlantı yok</option>
                    <option value="category">Kategoriye git</option>
                    <option value="product">Ürüne git</option>
                    <option value="url">HTTPS adresine git</option>
                  </select>
                </label>
                {banner.linkType === "category" && <select aria-label="Banner kategorisi" className={selectClass} value={banner.category || ""} onChange={event => patch(banner.id, { category: event.target.value })}>
                  <option value="">Kategori seçin</option>
                  {categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>}
                {banner.linkType === "product" && <div className="space-y-2">
                  <Input aria-label="Ürün ara" placeholder="Ürün adı veya stok kodu ara..." value={productSearch[banner.id] || ""} onChange={event => setProductSearch(current => ({ ...current, [banner.id]: event.target.value }))} />
                  <select aria-label="Bannerın ürünü" className={selectClass} value={selected} onChange={event => patch(banner.id, { productId: event.target.value || null })}>
                    <option value="">Ürün seçin</option>
                    {products.filter(product => campaignProductId(product.id) === selected || !search ||
                      search.split(/\s+/).every(term => `${product.name} ${product.sku || ""} ${product.brand || ""}`.toLocaleLowerCase("tr-TR").includes(term)))
                      .sort((a, b) => Number(campaignProductId(b.id) === selected) - Number(campaignProductId(a.id) === selected)).slice(0, 120)
                      .map(product => <option key={campaignProductId(product.id)} value={campaignProductId(product.id)}>{product.name}{product.sku ? " · " + product.sku : ""}</option>)}
                  </select>
                </div>}
                {banner.linkType === "url" && <Input type="url" aria-label="Banner adresi" placeholder="https://..." value={banner.externalUrl} onChange={event => patch(banner.id, { externalUrl: event.target.value })} />}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
