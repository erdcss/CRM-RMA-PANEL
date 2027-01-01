import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Calculator, Check, Copy, Minus, PackageSearch, Plus, RotateCcw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { DukkanMoneyInput } from "@/components/dukkan-money-input";
import { cn } from "@/lib/utils";
import {
  VAT_QUICK_RATES,
  calculateVat,
  parseQuantity,
  searchVatProducts,
  type VatMode,
} from "@/lib/vat-calculator";

type Product = {
  id: string;
  sku?: string | null;
  name?: string | null;
  brand?: string | null;
  barcode?: string | null;
  price?: string | number | null;
  units_per_box?: number | null;
};

const money = (value: number) =>
  value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
const percent = (value: number) => "%" + value.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const fieldClass =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-base tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const optionClass = (active: boolean) =>
  cn(
    "rounded-md px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
  );

async function getProducts(): Promise<Product[]> {
  const response = await fetch("/api/admin/b2b-products?view=business-list&images=deferred", {
    credentials: "include",
  });
  if (!response.ok) throw new Error("Ürünler alınamadı");
  return response.json();
}

export default function VatCalculatorDrawer() {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [product, setProduct] = useState<Product | null>(null);
  const [mode, setMode] = useState<VatMode>("excluded");
  const [amount, setAmount] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [rate, setRate] = useState("20");
  const [customRate, setCustomRate] = useState(false);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);

  const products = useQuery<Product[]>({
    queryKey: ["/api/admin/b2b-products", "vat-calculator"],
    queryFn: getProducts,
    enabled: open,
    staleTime: 60_000,
  });

  const matches = useMemo(() => searchVatProducts(products.data ?? [], search), [products.data, search]);
  const result = useMemo(
    () => calculateVat({ amount, quantity, rate, mode }),
    [amount, quantity, rate, mode],
  );
  const boxSize = Number(product?.units_per_box) > 1 ? Number(product?.units_per_box) : null;

  function selectProduct(next: Product) {
    const price = Number(next.price);
    setProduct(next);
    setSearch("");
    // B2B list prices are stored VAT-inclusive.
    setMode("included");
    setAmount(price > 0 ? String(price) : "");
    setQuantity("1");
    setCopied(null);
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    if (matches[0]) selectProduct(matches[0]);
  }

  function stepQuantity(step: number) {
    setQuantity(String(Math.min(9_999_999, Math.max(1, (parseQuantity(quantity) ?? 1) + step))));
  }

  function reset() {
    setSearch("");
    setProduct(null);
    setMode("excluded");
    setAmount("");
    setQuantity("1");
    setRate("20");
    setCustomRate(false);
    setCopied(null);
  }

  async function copyResult() {
    if (!result) return;
    const lines = [
      product?.name,
      `Adet: ${result.quantity.toLocaleString("tr-TR")}`,
      `KDV hariç: ${money(result.total.net)}`,
      `KDV (${percent(result.rate)}): ${money(result.total.vat)}`,
      `KDV dahil: ${money(result.total.gross)}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied("done");
    } catch {
      setCopied("failed");
    }
    window.setTimeout(() => setCopied(null), 2_000);
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button size="sm" variant="outline" className="text-foreground" data-testid="button-vat-calculator">
          <Calculator />
          KDV Hesapla
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="space-y-0 border-b px-5 py-4 pr-12 text-left">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-muted">
              <Calculator className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <SheetTitle className="text-base">KDV Hesapla</SheetTitle>
              <SheetDescription className="text-xs">
                Ürün seçin ya da tutarı kendiniz girin.
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          <section>
            <label htmlFor="vat-product" className="mb-1.5 block text-sm font-medium">
              Ürün <span className="font-normal text-muted-foreground">(isteğe bağlı)</span>
            </label>
            {product ? (
              <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold leading-5">{product.name || "Adsız ürün"}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {[product.sku, boxSize ? `Koli içi ${boxSize} adet` : null].filter(Boolean).join(" · ")}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {Number(product.price) > 0
                      ? `B2B fiyatı ${money(Number(product.price))} (KDV dahil)`
                      : "Bu ürünün kayıtlı fiyatı yok, tutarı elle girin."}
                  </div>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 shrink-0"
                  aria-label="Ürün seçimini kaldır"
                  onClick={() => setProduct(null)}
                >
                  <X />
                </Button>
              </div>
            ) : (
              <form onSubmit={submitSearch}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="vat-product"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Ürün adı, stok kodu veya barkod"
                    autoComplete="off"
                    className="pl-9 text-sm"
                  />
                </div>
                {search.trim() ? (
                  <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border">
                    {products.isLoading ? (
                      <p className="p-3 text-sm text-muted-foreground">Ürünler yükleniyor…</p>
                    ) : products.isError ? (
                      <div className="flex items-center justify-between gap-3 p-3 text-sm text-destructive">
                        Ürünler alınamadı.
                        <Button type="button" size="sm" variant="outline" onClick={() => void products.refetch()}>
                          Tekrar dene
                        </Button>
                      </div>
                    ) : matches.length ? (
                      matches.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectProduct(item)}
                          className="flex w-full items-center gap-3 border-b px-3 py-2.5 text-left last:border-b-0 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{item.name || "Adsız ürün"}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {[item.sku, item.brand].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <span className="shrink-0 text-sm font-semibold tabular-nums">
                            {Number(item.price) > 0 ? money(Number(item.price)) : "Fiyat yok"}
                          </span>
                        </button>
                      ))
                    ) : (
                      <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                        <PackageSearch className="h-4 w-4" />
                        Eşleşen ürün bulunamadı.
                      </p>
                    )}
                  </div>
                ) : null}
              </form>
            )}
          </section>

          <section>
            <div id="vat-mode" className="mb-1.5 text-sm font-medium">Girilen fiyat</div>
            <div role="group" aria-labelledby="vat-mode" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {([["excluded", "KDV hariç"], ["included", "KDV dahil"]] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                  className={optionClass(mode === value)}
                >
                  {label}
                </button>
              ))}
            </div>
            {product && mode === "excluded" ? (
              <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
                Ürünün B2B fiyatı KDV dahildir. Bu seçimle üzerine yeniden KDV eklenir.
              </p>
            ) : null}
          </section>

          <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-3">
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">Birim fiyat (₺)</span>
              <DukkanMoneyInput
                value={amount}
                onValueChange={setAmount}
                min={0.01}
                max={1_000_000_000}
                placeholder="0,00"
                className={fieldClass}
                data-testid="input-vat-amount"
              />
            </label>
            <div>
              <label htmlFor="vat-quantity" className="mb-1.5 block text-sm font-medium">Adet</label>
              <div className="flex h-11 items-center rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
                <button
                  type="button"
                  aria-label="Adedi azalt"
                  onClick={() => stepQuantity(-1)}
                  className="grid h-full w-9 shrink-0 place-items-center text-muted-foreground hover:text-foreground"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <input
                  id="vat-quantity"
                  inputMode="numeric"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value.replace(/\D/g, "").slice(0, 7))}
                  onBlur={() => setQuantity(String(parseQuantity(quantity) ?? 1))}
                  className="h-full w-full min-w-0 bg-transparent text-center text-base tabular-nums outline-none"
                />
                <button
                  type="button"
                  aria-label="Adedi artır"
                  onClick={() => stepQuantity(1)}
                  className="grid h-full w-9 shrink-0 place-items-center text-muted-foreground hover:text-foreground"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
            {boxSize ? (
              <div className="col-span-2 flex flex-wrap gap-2">
                {[1, 5, 10].map((boxes) => (
                  <Button
                    key={boxes}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setQuantity(String(boxSize * boxes))}
                  >
                    {boxes} koli ({(boxSize * boxes).toLocaleString("tr-TR")} adet)
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          <section>
            <div id="vat-rate" className="mb-1.5 text-sm font-medium">KDV oranı</div>
            <div role="group" aria-labelledby="vat-rate" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
              {VAT_QUICK_RATES.map((value) => {
                const active = !customRate && Number(rate) === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setCustomRate(false);
                      setRate(String(value));
                    }}
                    className={optionClass(active)}
                  >
                    %{value}
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={customRate}
                onClick={() => {
                  if (customRate) return;
                  setCustomRate(true);
                  setRate("");
                }}
                className={optionClass(customRate)}
              >
                Diğer
              </button>
            </div>
            {customRate ? (
              <input
                autoFocus
                aria-label="Özel KDV oranı (%)"
                inputMode="decimal"
                value={rate}
                onChange={(event) => setRate(event.target.value.replace(/[^\d.,]/g, "").slice(0, 6))}
                placeholder="Oran, örneğin 8"
                className={cn(fieldClass, "mt-2")}
              />
            ) : null}
          </section>
        </div>

        <div className="border-t bg-muted/30 px-5 py-4">
          <div aria-live="polite">
            <div className="flex items-end justify-between gap-3">
              <span className="text-sm font-medium">
                KDV tutarı{result ? ` (${percent(result.rate)})` : ""}
              </span>
              <span className="text-2xl font-bold tabular-nums" data-testid="text-vat-amount">
                {result ? money(result.total.vat) : "—"}
              </span>
            </div>
            <dl className="mt-3 space-y-1.5 border-t pt-3 text-sm tabular-nums">
              <ResultRow label="KDV hariç toplam" value={result ? money(result.total.net) : "—"} />
              <ResultRow label="KDV dahil toplam" value={result ? money(result.total.gross) : "—"} strong />
              {result && result.quantity > 1 ? (
                <ResultRow
                  label="1 adet (hariç / KDV / dahil)"
                  value={[result.unit.net, result.unit.vat, result.unit.gross].map(money).join(" / ")}
                  small
                />
              ) : null}
            </dl>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={reset}>
              <RotateCcw />
              Temizle
            </Button>
            <Button type="button" disabled={!result} onClick={() => void copyResult()}>
              {copied === "done" ? <Check /> : <Copy />}
              {copied === "done" ? "Kopyalandı" : copied === "failed" ? "Kopyalanamadı" : "Sonucu kopyala"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function ResultRow({ label, value, strong, small }: { label: string; value: string; strong?: boolean; small?: boolean }) {
  return (
    <div className={cn("flex flex-wrap items-baseline justify-between gap-x-3", small && "text-xs text-muted-foreground")}>
      <dt className={small ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd className={strong ? "font-semibold" : undefined}>{value}</dd>
    </div>
  );
}
