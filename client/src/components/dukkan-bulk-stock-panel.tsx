import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDownCircle, ArrowUpCircle, ListChecks, X } from "lucide-react";
import { cardStyle, fieldStyle, qty, stockRequest, type StockProduct } from "@/components/dukkan-stock-workspace";

/** Matches the server limit in server/dukkan-stock-adjustments.ts. */
export const MAX_BULK_STOCK_ITEMS = 200;

type Props = {
  base: string;
  products: StockProduct[];
  selectedIds: string[];
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onRemove: (id: string) => void;
  onSaved: () => void;
};

const validCount = (value: string) => {
  const count = Number(value);
  return value !== "" && Number.isFinite(count) && count > 0 && count <= 999999999 &&
    Math.abs(count * 1000 - Math.round(count * 1000)) <= 0.00001;
};

export function DukkanBulkStockPanel({ base, products, selectedIds, busy, onBusyChange, onRemove, onSaved }: Props) {
  const [mode, setMode] = useState<"in" | "out">("in");
  const [common, setCommon] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // One key per product, amount and note. If a response is lost and the batch is
  // sent again, even with other products added, saved lines are not posted twice.
  const requestKeys = useRef(new Map<string, string>());

  const rows = useMemo(() => {
    const byId = new Map(products.map(item => [String(item.id), item]));
    return selectedIds.flatMap(id => {
      const product = byId.get(id);
      if (!product) return [];
      const amount = amounts[id] ?? common;
      // In removal mode an explicit 0 means "clear all stock of this product".
      const zero = mode === "out" && amount !== "" && Number(amount) === 0;
      const valid = zero || validCount(amount);
      const stock = Number(product.stock ?? 0);
      const next = zero ? 0 : Math.round((stock + (mode === "in" ? 1 : -1) * Number(amount)) * 1000) / 1000;
      return [{ id, product, amount, zero, valid, stock, next, short: valid && mode === "out" && next < 0 }];
    });
  }, [products, selectedIds, amounts, common, mode]);

  useEffect(() => { if (selectedIds.length) setNotice(""); }, [selectedIds.length]);

  const missing = rows.filter(row => !row.valid).length;
  const short = rows.filter(row => row.short).length;
  const total = rows.reduce((sum, row) => sum + (!row.valid || row.zero ? 0 : Number(row.amount)), 0);
  const zeroed = rows.filter(row => row.zero).length;
  const ready = rows.length > 0 && !missing && !short && note.trim().length >= 3;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    const text = note.trim();
    const changed = rows.length - zeroed;
    const summary = [
      zeroed > 0 && zeroed + " ürünün TÜM stoğu SIFIRLANACAK.",
      changed > 0 && changed + " ürün için toplam " + qty(total) + " birim stok " +
        (mode === "in" ? "EKLENECEK." : "ÇIKARILACAK."),
    ].filter(Boolean).join("\n");
    if (!window.confirm(summary + "\nOnaylıyor musunuz?")) return;
    onBusyChange(true);
    setError("");
    setNotice("");
    try {
      await stockRequest(base + "/stock-movements/bulk", {
        method: "POST",
        body: JSON.stringify({
          note: text,
          items: rows.map(row => {
            const delta = mode === "in" ? Number(row.amount) : -Number(row.amount);
            const signature = JSON.stringify([row.id, row.zero ? "zero" : delta, text]);
            const requestKey = requestKeys.current.get(signature) ?? crypto.randomUUID();
            requestKeys.current.set(signature, requestKey);
            return row.zero
              ? { productId: Number(row.id), setZero: true, requestKey }
              : { productId: Number(row.id), delta, requestKey };
          }),
        }),
      });
      requestKeys.current.clear();
      setNotice(rows.length + " ürünün stoğu " + (mode === "in" ? "eklendi." : zeroed === rows.length ? "sıfırlandı." : "güncellendi."));
      setAmounts({});
      setCommon("");
      setNote("");
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      onBusyChange(false);
    }
  };

  return (
    <form onSubmit={submit} aria-label="Toplu stok işlemi" className={cardStyle + " p-4 sm:p-5"}>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-sm font-extrabold text-[#183a60]">
            <ListChecks size={18}/> Toplu Stok Yönetimi
          </h4>
          <span className="text-[11px] text-slate-400">Her ürünün hareket geçmişine ayrı kaydedilir.</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setMode("in")} aria-pressed={mode === "in"}
            className={"flex min-h-11 items-center justify-center gap-2 rounded-xl border text-sm font-bold " +
              (mode === "in" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-500")}>
            <ArrowDownCircle size={18}/> Stok Ekle
          </button>
          <button type="button" onClick={() => setMode("out")} aria-pressed={mode === "out"}
            className={"flex min-h-11 items-center justify-center gap-2 rounded-xl border text-sm font-bold " +
              (mode === "out" ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 bg-white text-slate-500")}>
            <ArrowUpCircle size={18}/> Stok Çıkar
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-[170px_minmax(0,1fr)]">
          <label className="min-w-0">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Tüm ürünlere miktar</span>
            <input type="number" min={mode === "out" ? "0" : "0.001"} max="999999999" step="0.001" value={common}
              onChange={e => { setCommon(e.target.value); setAmounts({}); }}
              placeholder="Örn. 12" className={fieldStyle}/>
          </label>
          <label className="min-w-0">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">İşlem açıklaması</span>
            <input required minLength={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)}
              placeholder="Sayım düzeltmesi, hasarlı ürün, stok girişi..." className={fieldStyle}/>
          </label>
        </div>

        {mode === "out" && (
          <p className="text-[11px] text-slate-500">Miktara <strong>0</strong> yazılan ürünlerin tüm stoğu sıfırlanır.</p>
        )}

        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#d3e0ee] px-4 py-10 text-center text-sm text-slate-500">
            Soldaki listeden ürünleri işaretleyin. Yeni arama yaptığınızda seçiminiz korunur.
          </p>
        ) : (
          <div className="max-h-[460px] overflow-auto rounded-xl border border-[#e3ecf6]">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[#f0f5fb] text-[#617991]">
                <tr>
                  <th className="px-3.5 py-3 font-bold">Ürün</th>
                  <th className="px-3 py-3 text-right font-bold">Mevcut</th>
                  <th className="w-[130px] px-3 py-3 font-bold">Miktar</th>
                  <th className="px-3 py-3 text-right font-bold">Yeni Stok</th>
                  <th className="w-10 px-2 py-3"><span className="sr-only">Çıkar</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id} className="border-t border-[#edf2f8]">
                    <td className="px-3.5 py-2.5">
                      <span className="block font-bold text-[#142d50]">{row.product.name || "İsimsiz ürün"}</span>
                      <span className="mt-0.5 block text-[11px] text-[#7a90a9]">{row.product.sku || "Stok kodu yok"}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-[#47617b]">{qty(row.stock)}</td>
                    <td className="px-3 py-2.5">
                      <input type="number" min={mode === "out" ? "0" : "0.001"} max="999999999" step="0.001" required value={row.amount}
                        aria-label={(row.product.name || "Ürün") + " miktarı"} aria-invalid={row.short}
                        onChange={e => setAmounts(old => ({ ...old, [row.id]: e.target.value }))}
                        className={fieldStyle + " !h-9 !px-2.5 tabular-nums" + (row.short ? " !border-red-300" : "")}/>
                    </td>
                    <td className={"whitespace-nowrap px-3 py-2.5 text-right font-extrabold tabular-nums " +
                      (!row.valid ? "text-slate-400" : mode === "in" ? "text-emerald-700" : "text-red-700")}>
                      {!row.valid ? "—" : row.short ? "Yetersiz stok" : qty(row.next)}
                    </td>
                    <td className="px-2 py-2.5">
                      <button type="button" onClick={() => onRemove(row.id)}
                        aria-label={(row.product.name || "Ürün") + " seçimden çıkar"}
                        className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                        <X size={15}/>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > 0 && (
          <p className="text-xs font-semibold text-[#426080]">
            {rows.length} ürün · toplam {qty(total)} birim
            {zeroed > 0 && <span className="text-red-700"> · {zeroed} ürünün stoğu sıfırlanacak</span>}
            {missing > 0 && <span className="text-amber-700"> · {missing} üründe geçerli miktar yok</span>}
            {short > 0 && <span className="text-red-700"> · {short} üründe stok yetersiz</span>}
          </p>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</p>}
        <button type="submit" disabled={!ready || busy}
          className={"inline-flex min-h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-bold text-white disabled:opacity-45 " +
            (mode === "in" ? "bg-[#126e57] hover:bg-[#07563e]" : "bg-[#b43636] hover:bg-[#912626]")}>
          {busy ? "Kaydediliyor…" : (rows.length ? rows.length + " Üründe " : "") + (mode === "in" ? "Stoğa Ekle ve Kaydet" : rows.length > 0 && zeroed === rows.length ? "Stoğu Sıfırla ve Kaydet" : "Stoktan Çıkar ve Kaydet")}
        </button>
      </fieldset>
    </form>
  );
}
