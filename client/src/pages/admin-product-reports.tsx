import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Eye, FileDown, Info, PackageCheck, RefreshCw, RotateCcw, Search, ShoppingCart, Store, Wallet } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { ORDER_BUCKET_LABELS, hasActivity, reportTotals, type OrderBucket, type ProductRow } from "@shared/product-report";
import { GROUPS, cell, count, money, sortValue, type Column } from "@/lib/product-report-columns";
import type { ReportPdfInput } from "@/lib/product-report-pdf";

type Report = Omit<ReportPdfInput, "storeName" | "filterLabel"> & {
  stores: { id: string; name: string }[];
  daily: { day: string; views: number; cartAdds: number; soldUnits: number }[];
};

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const shift = (day: string, days: number) => new Date(Date.parse(day + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
const PRESETS: [string, () => [string, string]][] = [
  ["Bugün", () => [today(), today()]],
  ["7 gün", () => [shift(today(), -6), today()]],
  ["30 gün", () => [shift(today(), -29), today()]],
  ["Bu ay", () => [today().slice(0, 8) + "01", today()]],
  ["Geçen ay", () => { const end = shift(today().slice(0, 8) + "01", -1); return [end.slice(0, 8) + "01", end]; }],
  ["90 gün", () => [shift(today(), -89), today()]],
];
const FILTERS = {
  active: ["Hareketi olan ürünler", hasActivity],
  all: ["Tüm ürünler", () => true],
  unsold: ["Bakıldı ama satılmadı", (r: ProductRow) => r.views > 0 && r.soldOrders === 0 && r.storeSoldQty === 0],
  cart: ["Şu an sepette bekleyen", (r: ProductRow) => r.inCartBoxes > 0],
  returned: ["İade olan", (r: ProductRow) => r.returnRequests + r.returnedUnits + r.storeReturnQty > 0],
} satisfies Record<string, [string, (r: ProductRow) => boolean]>;
type FilterId = keyof typeof FILTERS;
const PAGE = 50;
const shortDay = (day: string) => day.slice(8) + "." + day.slice(5, 7);
const select = "h-9 rounded-md border bg-background px-2 text-sm";

function fillDays(report: Report) {
  const byDay = new Map(report.daily.map(d => [d.day, d]));
  const days: Report["daily"] = [];
  for (let day = report.from, i = 0; day <= report.to && i < 1100; day = shift(day, 1), i++)
    days.push(byDay.get(day) || { day, views: 0, cartAdds: 0, soldUnits: 0 });
  return days;
}

function Kpi({ icon: Icon, label, value, note }: { icon: typeof Eye; label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Icon className="h-4 w-4" />{label}</div>
      <div className="mt-2 text-2xl font-bold tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-muted-foreground">{note}</div>
    </div>
  );
}

const tooltipStyle = { background: "hsl(var(--background))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12, color: "hsl(var(--foreground))" };
const axis = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

export default function AdminProductReports() {
  const { toast } = useToast();
  const [[from, to], setRange] = useState<[string, string]>(() => [shift(today(), -29), today()]);
  const [storeId, setStoreId] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterId>("active");
  const [groupId, setGroupId] = useState(GROUPS[0].id);
  const [sort, setSort] = useState<{ key: Column["key"] | "name"; down: boolean }>({ key: "views", down: true });
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<ProductRow | null>(null);
  const [exporting, setExporting] = useState(false);
  const validRange = Boolean(from && to && from <= to);

  const query = useQuery<Report>({
    queryKey: ["/api/admin/product-report", from, to, storeId],
    enabled: validRange,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const response = await fetch(`/api/admin/product-report?from=${from}&to=${to}${storeId ? "&storeId=" + storeId : ""}`, { credentials: "include" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Rapor alınamadı");
      return body as Report;
    },
  });
  const report = query.data;
  const group = GROUPS.find(g => g.id === groupId)!;

  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("tr-TR");
    const list = (report?.products || []).filter(r => FILTERS[filter][1](r) && (!term || (r.name + " " + r.sku).toLocaleLowerCase("tr-TR").includes(term)));
    return list.sort((a, b) => {
      const order = sort.key === "name" ? a.name.localeCompare(b.name, "tr") : sortValue(a, sort.key) - sortValue(b, sort.key);
      return (sort.down ? -order : order) || a.name.localeCompare(b.name, "tr");
    });
  }, [report, search, filter, sort]);
  useEffect(() => setPage(0), [search, filter, from, to, storeId]);
  const totals = useMemo(() => reportTotals(report?.products || []), [report]);
  const days = useMemo(() => report ? fillDays(report) : [], [report]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE));
  const storeName = report?.stores.find(s => s.id === storeId)?.name || "Tüm mağazalar";

  const header = (key: Column["key"] | "name", label: string, help?: string, right = true) => (
    <th key={key} title={help} className={"px-3 py-2 font-semibold " + (right ? "text-right" : "text-left")} aria-sort={sort.key === key ? (sort.down ? "descending" : "ascending") : "none"}>
      <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort(s => ({ key, down: s.key === key ? !s.down : key !== "name" }))}>
        {label}{sort.key === key && (sort.down ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </th>
  );

  async function exportPdf() {
    if (!report) return;
    setExporting(true);
    try {
      const [{ renderProductReportPdf }, { registerInvoiceFonts }] = await Promise.all([import("@/lib/product-report-pdf"), import("@/lib/dukkan-vector-pdf")]);
      const filterLabel = FILTERS[filter][0] + (search.trim() ? ` · arama: “${search.trim()}”` : "");
      const pdf = await renderProductReportPdf({ ...report, products: rows, storeName, filterLabel }, registerInvoiceFonts);
      pdf.save(`urun-raporu-${report.from}_${report.to}.pdf`);
    } catch (error) {
      console.error(error);
      toast({ title: "PDF hazırlanamadı", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto">
    <div className="mx-auto w-full max-w-[1500px] space-y-4 p-4 md:p-6 [--s1:#2a78d6] [--s2:#008300] dark:[--s1:#338ced] dark:[--s2:#2f9e2f]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Ürün Raporları</h1>
          <p className="text-sm text-muted-foreground">B2B göz atma, sepet, satın alma ve iade hareketleri ile mağaza satışları</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => query.refetch()} disabled={query.isFetching}>
            <RefreshCw className={"mr-2 h-4 w-4 " + (query.isFetching ? "animate-spin" : "")} />Yenile
          </Button>
          <Button onClick={exportPdf} disabled={!report || exporting || !rows.length || query.isPlaceholderData}>
            <FileDown className="mr-2 h-4 w-4" />{exporting ? "Hazırlanıyor…" : "PDF dışa aktar"}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap gap-1">
          {PRESETS.map(([label, range]) => {
            const [a, b] = range();
            // İki kısayol aynı aralığa denk gelebilir; yalnız ilki işaretlenir.
            const active = PRESETS.find(([, other]) => other().join() === from + "," + to)?.[0] === label;
            return <Button key={label} size="sm" variant={active ? "default" : "outline"} onClick={() => setRange([a, b])}>{label}</Button>;
          })}
        </div>
        <label className="text-xs font-medium text-muted-foreground">Başlangıç
          <Input type="date" className="mt-1 h-9 w-40" value={from} max={to} onChange={e => setRange([e.target.value, to])} />
        </label>
        <label className="text-xs font-medium text-muted-foreground">Bitiş
          <Input type="date" className="mt-1 h-9 w-40" value={to} min={from} onChange={e => setRange([from, e.target.value])} />
        </label>
        <label className="text-xs font-medium text-muted-foreground">Mağaza
          <select className={select + " mt-1 block text-foreground"} value={storeId} onChange={e => setStoreId(e.target.value)}>
            <option value="">Tüm mağazalar</option>
            {report?.stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      </div>

      {!validRange && <p className="text-sm text-destructive">Başlangıç tarihi bitiş tarihinden sonra olamaz.</p>}
      {query.isError && <p className="rounded-lg border border-destructive p-3 text-sm text-destructive">{(query.error as Error).message}</p>}
      {query.isLoading && <p className="py-10 text-center text-sm text-muted-foreground">Rapor hazırlanıyor…</p>}

      {report && (
        <div className={query.isPlaceholderData ? "space-y-4 opacity-60" : "space-y-4"}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            <Kpi icon={Eye} label="Ürün görüntüleme" value={count(totals.views)} note={count(report.visitors) + " ziyaretçi"} />
            <Kpi icon={ShoppingCart} label="Sepete ekleme" value={count(totals.cartAdds)} note={"Şu an sepette " + count(totals.inCartBoxes) + " koli"} />
            <Kpi icon={PackageCheck} label="Satılan B2B adet" value={count(totals.soldUnits)} note={count(report.orderSummary.paid.count) + " onaylı sipariş"} />
            <Kpi icon={Wallet} label="B2B ürün cirosu" value={money(totals.revenue)} note="Ödemesi onaylı siparişler" />
            <Kpi icon={Store} label="Mağaza ürün cirosu" value={money(totals.storeRevenue)} note={count(totals.storeSoldQty) + " adet satış"} />
            <Kpi icon={RotateCcw} label="İade" value={count(totals.returnedUnits + totals.storeReturnQty)} note={report.returnSummary.total + " B2B iade talebi"} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className="rounded-xl border bg-card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Günlük ilgi</h2>
                <div className="flex gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[var(--s1)]" />Görüntüleme</span>
                  <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[var(--s2)]" />Sepete ekleme</span>
                </div>
              </div>
              <div className="h-52">
                <ResponsiveContainer>
                  <LineChart data={days} margin={{ left: -15, right: 8 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="day" tickFormatter={shortDay} tick={axis} minTickGap={24} tickLine={false} />
                    <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={shortDay} />
                    <Line dataKey="views" name="Görüntüleme" stroke="var(--s1)" strokeWidth={2} dot={days.length < 2} isAnimationActive={false} />
                    <Line dataKey="cartAdds" name="Sepete ekleme" stroke="var(--s2)" strokeWidth={2} dot={days.length < 2} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-3 text-sm font-semibold">Günlük satılan B2B adet</h2>
              <div className="h-52">
                <ResponsiveContainer>
                  <BarChart data={days} margin={{ left: -15, right: 8 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="day" tickFormatter={shortDay} tick={axis} minTickGap={24} tickLine={false} />
                    <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={shortDay} cursor={{ fill: "hsl(var(--muted))" }} />
                    <Bar dataKey="soldUnits" name="Satılan adet" fill="var(--s1)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">B2B sipariş durumları</h2>
            <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-5">
              {(Object.keys(ORDER_BUCKET_LABELS) as OrderBucket[]).map(k => (
                <div key={k} className="rounded-lg border bg-background p-3">
                  <div className="text-xs text-muted-foreground">{ORDER_BUCKET_LABELS[k]}</div>
                  <div className="text-lg font-bold tabular-nums">{count(report.orderSummary[k].count)}</div>
                  <div className="text-xs tabular-nums text-muted-foreground">{money(report.orderSummary[k].amount)}</div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Hazırlanıyor: <b>{report.preparingOrders}</b> · Sevk edildi: <b>{report.shippedOrders}</b> · İptal talebi: <b>{report.cancelRequestedOrders}</b> · İade talebi: <b>{report.returnSummary.total}</b> (bekleyen {report.returnSummary.pending}, onaylı {report.returnSummary.approved}, reddedilen {report.returnSummary.rejected})
            </p>
          </section>

          <section className="rounded-xl border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b p-3">
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="Rapor görünümü">
                {GROUPS.map(g => (
                  <Button key={g.id} role="tab" aria-selected={g.id === groupId} size="sm" variant={g.id === groupId ? "default" : "ghost"}
                    onClick={() => { setGroupId(g.id); setSort({ key: g.columns[0].key, down: true }); setPage(0); }}>{g.label}</Button>
                ))}
              </div>
              <div className="ml-auto flex flex-wrap gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input className="h-9 w-56 pl-8" placeholder="Ürün adı veya stok kodu" value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                <select aria-label="Ürün filtresi" className={select} value={filter} onChange={e => setFilter(e.target.value as FilterId)}>
                  {Object.entries(FILTERS).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="border-b text-xs text-muted-foreground">
                  <tr>{header("name", "Ürün", undefined, false)}{group.columns.map(c => header(c.key, c.label, c.help))}</tr>
                </thead>
                <tbody>
                  {rows.slice(page * PAGE, (page + 1) * PAGE).map(row => (
                    <tr key={row.key} className="border-b last:border-0 hover:bg-muted/50">
                      <td className="max-w-[360px] px-3 py-2">
                        <button type="button" className="text-left" onClick={() => setDetail(row)}>
                          <span className="block font-medium hover:underline">{row.name}</span>
                          <span className="text-xs text-muted-foreground">{[row.sku, row.channel === "store" ? "Yalnız mağaza" : row.channel === "supplier" ? "Tedarikçi" : "", row.active === false ? "Pasif" : ""].filter(Boolean).join(" · ")}</span>
                        </button>
                      </td>
                      {group.columns.map(c => <td key={c.key} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{cell(row, c.key)}</td>)}
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={group.columns.length + 1} className="px-3 py-10 text-center text-muted-foreground">Bu seçimde ürün yok.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-2 border-t p-3 text-xs text-muted-foreground">
              <span>{rows.length} ürün</span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Önceki</Button>
                <span>{page + 1} / {pageCount}</span>
                <Button size="sm" variant="outline" disabled={page + 1 >= pageCount} onClick={() => setPage(p => p + 1)}>Sonraki</Button>
              </div>
            </div>
          </section>

          <p className="flex gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Sepete ekleme yalnızca giriş yapmış müşterilerde sayılır{report.cartTrackingSince ? `, ${report.cartTrackingSince.split("-").reverse().join(".")} tarihinden itibaren kaydedilir` : ""} ve aynı müşterinin aynı ürünü aynı gün tekrar eklemesi bir kez sayılır. Mobil görüntüleme ve inceleme süresi kayıtları 90 gün saklanır. Mağaza satışlarına B2B siparişinden kesilen faturalar dahil değildir.
            </span>
          </p>
        </div>
      )}

      <Dialog open={Boolean(detail)} onOpenChange={open => !open && setDetail(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>{detail.name}</DialogTitle>
                <DialogDescription>{detail.sku || "Stok kodu yok"} · {from.split("-").reverse().join(".")} – {to.split("-").reverse().join(".")}</DialogDescription>
              </DialogHeader>
              {GROUPS.map(g => (
                <div key={g.id}>
                  <h3 className="mb-2 text-sm font-semibold">{g.label}</h3>
                  <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {g.columns.map(c => (
                      <div key={c.key} className="rounded-lg border p-2">
                        <dt className="text-[11px] text-muted-foreground">{c.label}</dt>
                        <dd className="font-semibold tabular-nums">{cell(detail, c.key)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">Görüntülemelerin {count(detail.webViews)} tanesi web, {count(detail.mobileViews)} tanesi mobil uygulamadan.</p>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
    </div>
  );
}
