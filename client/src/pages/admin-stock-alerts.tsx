import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, BellRing, PackageSearch, RefreshCw, Send, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

type Product = { kind: string; id: string; name: string; sku: string; stock: number; waiting: number; first_request: string; last_request: string };
type Waiting = { id: string; product: string; sku: string; customer: string; email: string; requested_at: string };
type Sent = { id: string; product: string; sku: string; customer: string; sent_at: string; read_at: string | null; devices: number; accepted: number; queued: number; failed: number };
type Failed = { id: string; product: string; sku: string; customer: string; attempts: number; error: string | null; failed_at: string };
type Report = {
  summary: { waiting: number; products: number; notified: number; queued: number; failed: number };
  products: Product[]; waiting: Waiting[]; sent: Sent[]; failed: Failed[];
};

const tabs = [
  ["products", "En çok beklenen ürünler"],
  ["waiting", "Bekleyen talepler"],
  ["sent", "Gönderilenler"],
  ["failed", "Başarısızlar"],
] as const;
type Tab = (typeof tabs)[number][0];

const when = (value: string) => new Date(value).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" });

function pushState(row: Sent) {
  if (!row.devices) return "Uygulama içi (telefon bildirimi kapalı)";
  if (row.accepted) return "Telefona gönderildi" + (row.failed ? ` · ${row.failed} cihaz başarısız` : "");
  return row.queued ? "Yeniden denenecek" : "Telefona gönderilemedi";
}

export default function AdminStockAlerts() {
  const { toast } = useToast();
  const { data: user } = useQuery<{ role?: string } | null>({ queryKey: ["/api/auth/me"], retry: false, staleTime: 15_000 });
  const [tab, setTab] = useState<Tab>("products");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [testing, setTesting] = useState(false);
  const [testCustomer, setTestCustomer] = useState("");
  const targets = useQuery<{ id: number; customer: string; devices: number }[]>({
    queryKey: ["/api/admin/b2b-stock-alerts/test-targets"],
    enabled: user?.role === "super_admin",
  });
  const query = useMemo(() => new URLSearchParams(Object.entries({ q: q.trim(), from, to }).filter(([, v]) => v)).toString(), [q, from, to]);
  const { data, isLoading, isFetching, error, refetch } = useQuery<Report>({
    queryKey: ["/api/admin/b2b-stock-alerts", query],
    queryFn: async () => {
      const response = await fetch("/api/admin/b2b-stock-alerts" + (query ? "?" + query : ""), { credentials: "include" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Stok bildirim talepleri yüklenemedi");
      return body;
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

  async function sendTest() {
    setTesting(true);
    try {
      const response = await fetch("/api/admin/b2b-stock-alerts/test", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerId: Number(testCustomer) }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Test bildirimi gönderilemedi");
      toast({ title: "Test bildirimi gönderildi", description: `${body.customer} hesabının Çalışkan B2B uygulamasına gönderildi (${body.accepted} cihaz).` });
    } catch (failure) {
      toast({ title: "Test bildirimi gönderilemedi", description: failure instanceof Error ? failure.message : "Tekrar deneyin", variant: "destructive" });
    } finally {
      setTesting(false);
    }
  }

  const summary = data?.summary;
  const cards = [
    { label: "Bekleyen bildirim", value: summary?.waiting, icon: Users },
    { label: "Beklenen ürün", value: summary?.products, icon: PackageSearch },
    { label: "Gönderilen bildirim", value: summary?.notified, icon: BellRing },
    { label: "Başarısız cihaz gönderimi", value: summary?.failed, icon: AlertTriangle },
  ];
  const most = Math.max(1, ...(data?.products.map(product => product.waiting) ?? []));
  const rows = data?.[tab] ?? [];

  return (
    <div className="h-full overflow-y-auto bg-muted/20">
      <div className="mx-auto max-w-6xl p-5 sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black tracking-tight">Stok Bildirim Talepleri</h1>
            <p className="text-sm text-muted-foreground">Müşterilerin beklediği ürünler ve gönderilen stok bildirimleri.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw className={"mr-2 h-4 w-4" + (isFetching ? " animate-spin" : "")} />Yenile
            </Button>
            {user?.role === "super_admin" ? (
              <>
                <select aria-label="Test alacak müşteri" className="h-9 max-w-[240px] rounded-md border bg-background px-2 text-sm"
                  value={testCustomer} onChange={event => setTestCustomer(event.target.value)}>
                  <option value="">{targets.data?.length === 0 ? "Bildirimi açık B2B telefonu yok" : "Test alacak müşteriyi seçin"}</option>
                  {targets.data?.map(target => <option key={target.id} value={target.id}>{target.customer}</option>)}
                </select>
                <Button onClick={() => void sendTest()} disabled={testing || !testCustomer}>
                  <Send className="mr-2 h-4 w-4" />{testing ? "Gönderiliyor…" : "B2B uygulamasına test gönder"}
                </Button>
              </>
            ) : null}
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cards.map(({ label, value, icon: Icon }) => (
            <div key={label} className="rounded-2xl border bg-background p-4">
              <Icon className="h-5 w-5 text-muted-foreground" />
              <div className="mt-2 text-2xl font-black">{value ?? "–"}</div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </div>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="min-w-[200px] flex-1 text-xs text-muted-foreground">Ürün adı veya stok kodu
            <Input className="mt-1" value={q} onChange={event => setQ(event.target.value)} placeholder="Örn. CV-026L" />
          </label>
          <label className="text-xs text-muted-foreground">Başlangıç
            <Input className="mt-1" type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} />
          </label>
          <label className="text-xs text-muted-foreground">Bitiş
            <Input className="mt-1" type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} />
          </label>
          {query ? <Button variant="ghost" onClick={() => { setQ(""); setFrom(""); setTo(""); }}>Filtreyi temizle</Button> : null}
        </div>

        <div className="mb-3 flex flex-wrap gap-2" role="tablist">
          {tabs.map(([id, label]) => (
            <Button key={id} size="sm" role="tab" aria-selected={tab === id} variant={tab === id ? "default" : "outline"} onClick={() => setTab(id)}>
              {label}{data ? ` (${data[id].length})` : ""}
            </Button>
          ))}
        </div>

        <section className="overflow-x-auto rounded-2xl border bg-background">
          {error ? <p className="p-6 text-sm text-destructive">{error.message}</p>
            : isLoading ? <p className="p-6 text-sm text-muted-foreground">Yükleniyor…</p>
            : !rows.length ? <p className="p-10 text-center text-sm text-muted-foreground">{query ? "Bu filtreye uygun kayıt yok." : "Henüz kayıt yok."}</p>
            : (
              <table className="w-full min-w-[640px] text-left text-sm">
                {tab === "products" ? <>
                  <Head cells={["Ürün", "Bekleyen müşteri", "Mevcut stok", "İlk talep", "Son talep"]} />
                  <tbody className="divide-y">{data!.products.map(row => (
                    <tr key={row.kind + row.id}>
                      <ProductCell name={row.name} sku={row.sku} />
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <strong className="w-8">{row.waiting}</strong>
                          <div className="h-2 w-28 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${(row.waiting / most) * 100}%` }} /></div>
                        </div>
                      </td>
                      <td className="p-3">{row.stock}</td><td className="p-3">{when(row.first_request)}</td><td className="p-3">{when(row.last_request)}</td>
                    </tr>))}</tbody>
                </> : tab === "waiting" ? <>
                  <Head cells={["Firma", "Ürün", "Talep tarihi"]} />
                  <tbody className="divide-y">{data!.waiting.map(row => (
                    <tr key={row.id}><td className="p-3"><strong>{row.customer}</strong><div className="text-xs text-muted-foreground">{row.email}</div></td>
                      <ProductCell name={row.product} sku={row.sku} /><td className="p-3">{when(row.requested_at)}</td></tr>))}</tbody>
                </> : tab === "sent" ? <>
                  <Head cells={["Firma", "Ürün", "Durum", "Tarih", "Okundu"]} />
                  <tbody className="divide-y">{data!.sent.map(row => (
                    <tr key={row.id}><td className="p-3 font-semibold">{row.customer}</td><ProductCell name={row.product} sku={row.sku} />
                      <td className="p-3">{pushState(row)}</td><td className="p-3">{when(row.sent_at)}</td><td className="p-3">{row.read_at ? "Evet" : "Hayır"}</td></tr>))}</tbody>
                </> : <>
                  <Head cells={["Firma", "Ürün", "Neden", "Deneme", "Tarih"]} />
                  <tbody className="divide-y">{data!.failed.map(row => (
                    <tr key={row.id}><td className="p-3 font-semibold">{row.customer}</td><ProductCell name={row.product} sku={row.sku} />
                      <td className="p-3">{row.error || "Bilinmeyen hata"}</td><td className="p-3">{row.attempts}</td><td className="p-3">{when(row.failed_at)}</td></tr>))}</tbody>
                </>}
              </table>
            )}
        </section>
      </div>
    </div>
  );
}

function Head({ cells }: { cells: string[] }) {
  return <thead className="border-b text-xs text-muted-foreground"><tr>{cells.map(cell => <th key={cell} className="p-3 font-medium">{cell}</th>)}</tr></thead>;
}
function ProductCell({ name, sku }: { name: string; sku: string }) {
  return <td className="p-3"><div className="font-medium">{name}</div>{sku ? <div className="text-xs text-muted-foreground">{sku}</div> : null}</td>;
}
