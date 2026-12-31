import type { ReactNode } from "react";
import { Area, ComposedChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { Coins, Monitor, Smartphone, Package, Building2, Headphones, Zap, BarChart3 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Activity,
  ArrowUpRight,
  Eye,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  ShoppingBasket,
  TrendingUp,
  Users,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import ShortageAnalyticsSection from "@/components/dashboard/shortage-analytics-section";
import LivePageVisitors from "@/components/dashboard/live-page-visitors";
import VatCalculatorDrawer from "@/components/dashboard/vat-calculator-drawer";

type DashboardOverview = {
  sessionUsers: number;
  liveUsers: number;
  liveWebUsers: number;
  liveAppUsers: number;
  conversionRate: number;
  orderCount: number;
  approvedTodayOrderCount: number;
  activeReturns: number;
  todayRevenue?: number | null;
  lowStock?: number;
  openSupport?: number;
  salesTrend?: {date:string;orders:number;revenue:number}[] | null;
  channelSessions?: {channel:string;count:number}[] | null;
  lowStockProducts?: {id:string|number;name:string;sku:string;stock:number;units_per_box:number}[] | null;
  recentOrders: Array<{
    id: string | number;
    order_number?: string | null;
    customer_email?: string | null;
    company_name?: string | null;
    city?: string | null;
    district?: string | null;
    status: string;
    item_count: number;
    total_amount: string | number;
    created_at: string;
  }>;
  recentApprovedOrders: DashboardOverview["recentOrders"];
  recentReturns: Array<{
    id: number;
    name?: string | null;
    brand?: string | null;
    status: string;
    created_at: string;
    customer_name?: string | null;
  }>;
  topSearches: Array<{ query: string; count: number }>;
  topViewedProducts: Array<{ product_id: string; name?: string | null; count: number }>;
};

async function getOverview(): Promise<DashboardOverview> {
  const response = await fetch("/api/admin/dashboard-overview", { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new Error("Dashboard verileri alınamadı");
  return response.json();
}

function approvedStatusLabel(status: string) {
  const normalized = status.trim().toLowerCase();
  return normalized === "paid" ? "Ödeme onaylandı" : "Onaylandı";
}

export default function Dashboard() {
  const {
    data,
    isLoading,
    isError,
    error,
    dataUpdatedAt,
    refetch,
    isFetching,
  } = useQuery<DashboardOverview>({
    queryKey: ["/api/admin/dashboard-overview"],
    queryFn: getOverview,
    refetchInterval: 15_000,
    staleTime: 5_000,
    refetchOnWindowFocus: true,
    retry: 2,
  });

  // Uses the same authenticated admin-only basket summary as the Orders page.
  const {data:waitingCarts}=useQuery<{customerCount:number;totalItems:number;pendingReminders:number}>({
    queryKey:["/api/admin/b2b-pending-carts"],
    queryFn:async()=>{
      const response=await fetch("/api/admin/b2b-pending-carts",{credentials:"include",cache:"no-store"});
      if(!response.ok)throw Error("Sepet özeti alınamadı");
      return response.json();
    },
    refetchInterval:30_000,
  });
  // Never fall back to recentOrders: it includes unpaid/awaiting-bank orders.
  const approvedOrders = data?.recentApprovedOrders ?? [];

  return (
    <div className="h-full overflow-y-auto bg-muted/20">
      <div className="mx-auto max-w-[1800px] space-y-4 p-3 md:p-5 xl:p-6">
        <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <Badge variant="secondary" className="gap-1.5">
                <Activity className="h-3.5 w-3.5" />
                Canlı Operasyon
              </Badge>
            </div>
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Yönetim Dashboard</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground md:text-base">
              Çalışkan B2B · Satış performansı, ziyaretçiler ve operasyonların anlık durumu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {dataUpdatedAt ? (
              <span>Son güncelleme {new Date(dataUpdatedAt).toLocaleTimeString("tr-TR",{timeZone:"Europe/Istanbul"})}</span>
            ) : null}
            <VatCalculatorDrawer />
            <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
              Yenile
            </Button>
          </div>
        </section>

        {isError ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <div className="font-semibold">Dashboard verileri şu anda alınamadı.</div>
            <div className="mt-1 text-xs opacity-80">
              {error instanceof Error ? error.message : "Veri kaynağına bağlanılamadı."}
            </div>
          </div>
        ) : null}

        <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-7">
          <MetricCard
            loading={isLoading}
            title="Oturum Kullanıcısı"
            value={data?.sessionUsers ?? "—"}
            helper="Bugünkü tekil ziyaretçiler"
            icon={<Users className="h-5 w-5" />}
          />
          <MetricCard
            loading={isLoading}
            title="Canlı Kullanıcı"
            value={data?.liveUsers ?? "—"}
            helper="Web + uygulama · Son 5 dakika"
            icon={<Activity className="h-5 w-5" />}
            live
          />
          <MetricCard
            loading={isLoading}
            title="Web Canlı"
            value={data?.liveWebUsers ?? "—"}
            helper="Aktif web ziyaretçisi · Son 5 dakika"
            icon={<Monitor className="h-5 w-5" />}
            live
          />
          <MetricCard
            loading={isLoading}
            title="App Canlı"
            value={data?.liveAppUsers ?? "—"}
            helper="Aktif B2B mobil uygulaması · Son 5 dakika"
            icon={<Smartphone className="h-5 w-5" />}
            live
          />
          <MetricCard
            loading={isLoading}
            title="Dönüşüm Oranı"
            value={data ? `%${Number(data.conversionRate).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}` : "—"}
            helper="Bugünkü sipariş / oturum"
            icon={<TrendingUp className="h-5 w-5" />}
          />
          <MetricCard
            loading={isLoading}
            title="Bugünkü Sipariş"
            value={data?.orderCount ?? "—"}
            helper="B2B sipariş adedi"
            icon={<ShoppingCart className="h-5 w-5" />}
          />
          <MetricCard loading={isLoading} title="Bugünkü Ciro" value={data?.todayRevenue==null?"—":money(data.todayRevenue)} helper="Geçerli, onaylı siparişler" icon={<Coins className="h-5 w-5" />}/>
        </section>

        <Link href="/siparisler?tab=pending" className="group flex flex-wrap items-center gap-3 rounded-xl border bg-background p-3 transition-colors hover:bg-muted/40">
          <span className="rounded-lg bg-muted p-3"><ShoppingBasket className="h-6 w-6"/></span>
          <div className="min-w-0 flex-1">
            <div className="font-bold">Sepette Bekleyen Ürünler</div>
            <p className="mt-1 text-xs text-muted-foreground">
              {waitingCarts?`${waitingCarts.customerCount} firma · ${waitingCarts.totalItems} ürün · ${waitingCarts.pendingReminders} bekleyen hatırlatma`:"Sepet verileri bekleniyor"}
            </p>
          </div>
          <ArrowUpRight className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-0.5"/>
        </Link>
        <section className="grid items-stretch gap-3 lg:grid-cols-2 xl:grid-cols-[1.2fr_1.15fr_0.85fr]">
          <LivePageVisitors />
          <SalesPerformance rows={data?.salesTrend} loading={isLoading}/>
          <ChannelDistribution rows={data?.channelSessions} loading={isLoading}/>
        </section>

        <section className="grid gap-3 lg:grid-cols-2 xl:grid-cols-[1.55fr_0.8fr_0.85fr]">
          <Card className="overflow-hidden">
            <CardHeader className="border-b bg-background/60 p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShoppingCart className="h-5 w-5" />
                    Bugünün Onaylanan Siparişleri
                  </CardTitle>
                  <CardDescription className="mt-1">Bugün verilen ve onaylanan B2B siparişleri · Türkiye saati</CardDescription>
                </div>
                <div className="flex flex-wrap justify-end gap-2"><Badge variant="outline">{data?.approvedTodayOrderCount ?? "—"} bugün onaylandı</Badge><Link href="/siparisler" className="text-xs font-medium text-primary">Tüm siparişler →</Link></div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {isLoading ? (
                <LoadingRows />
              ) : approvedOrders.length === 0 ? (
                <EmptyState
                  icon={<PackageCheck className="h-8 w-8" />}
                  title="Bugün onaylanan sipariş yok"
                  text="Bugün verilen ve onaylanan siparişler burada listelenecek."
                />
              ) : (
                <div className="max-h-[320px] divide-y overflow-y-auto">
                  {approvedOrders.map((order) => (
                    <div key={order.id} className="grid gap-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:items-center">
                      <div className="min-w-0">
                        <div className="break-words font-semibold">{order.company_name || "Firma adı kayıtlı değil"}</div>
                        <div className="mt-1 break-all text-xs text-muted-foreground">#{order.order_number || order.id}</div>
                        {order.customer_email && <div className="mt-1 break-all text-xs text-muted-foreground">{order.customer_email}</div>}
                      </div>
                      <div className="min-w-0 text-sm">
                        <div className="break-words font-medium">{[order.city, order.district].filter(Boolean).join(" / ") || "İl / ilçe kayıtlı değil"}</div>
                        <div className="mt-1 text-xs text-muted-foreground">{order.item_count || 0} ürün</div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {new Date(order.created_at).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                        <div className="whitespace-nowrap text-base font-bold tabular-nums">
                          {Number(order.total_amount || 0).toLocaleString("tr-TR", { style: "currency", currency: "TRY" })}
                        </div>
                        <Badge variant="default" className={order.status.trim().toLowerCase() === "paid" ? "border-transparent bg-green-600 text-white hover:bg-green-600" : undefined}>
                          {approvedStatusLabel(order.status)}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader className="border-b bg-background/60 p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <RotateCcw className="h-5 w-5" />
                    İadeler
                  </CardTitle>
                  <CardDescription className="mt-1">Son RMA iade kayıtları</CardDescription>
                </div>
                <div className="flex flex-col items-end gap-2"><Badge variant={(data?.activeReturns??0)>0?"destructive":"secondary"}>{data?.activeReturns ?? "—"} aktif</Badge><Link href="/iade-islemleri" className="text-xs font-medium text-primary">Tüm iadeler →</Link></div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {isLoading ? (
                <LoadingRows rows={5} />
              ) : (data?.recentReturns?.length ?? 0) === 0 ? (
                <EmptyState
                  icon={<RotateCcw className="h-8 w-8" />}
                  title="İade kaydı yok"
                  text="Yeni iadeler RMA modülünden oluşturulduğunda burada görünür."
                />
              ) : (
                <div className="divide-y">
                  {data?.recentReturns.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{item.name || "Ürün"}</div>
                        <div className="mt-1 truncate text-xs text-muted-foreground">
                          {item.customer_name || item.brand || "Müşteri bilgisi yok"}
                        </div>
                      </div>
                      <Badge variant="outline" className="shrink-0">{item.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <StockAlerts rows={data?.lowStockProducts} count={data?.lowStock} loading={isLoading}/>
        </section>
        <Card><CardContent className="flex flex-wrap items-center gap-2 p-3"><div className="mr-3 flex items-center gap-2 font-semibold"><Zap className="h-5 w-5 text-primary"/> Hızlı İşlemler</div>{[{href:"/siparisler",label:"Siparişler",icon:ShoppingCart},{href:"/urunler",label:"Ürünler",icon:Package},{href:"/b2b-musteriler",label:"Firmalar / Bayiler",icon:Building2},{href:"/iade-islemleri",label:"İadeler",icon:RotateCcw},{href:"/destek",label:"Destek",icon:Headphones},{href:"/dukkan",label:"Çalışkan Dükkan",icon:ShoppingBasket}].map(item=><Link key={item.href} href={item.href} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted"><item.icon className="h-4 w-4 text-primary"/>{item.label}</Link>)}</CardContent></Card>
        <details className="rounded-xl border bg-background p-3"><summary className="cursor-pointer text-sm font-semibold">Detaylı ziyaretçi ve eksik listesi analizleri</summary>
        <section className="mt-4 grid gap-3 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Search className="h-5 w-5" />
                En Çok Aratılan Ürünler
              </CardTitle>
              <CardDescription>Son 30 gündeki B2B arama eğilimleri</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <LoadingSearches />
              ) : (data?.topSearches?.length ?? 0) === 0 ? (
                <EmptyState
                  compact
                  icon={<Search className="h-7 w-7" />}
                  title="Henüz arama verisi yok"
                  text="B2B ziyaretçileri arama yaptıkça sonuçlar burada birikecek."
                />
              ) : (
                <div className="space-y-3">
                  {data?.topSearches.map((item, index) => (
                    <div key={`${item.query}-${index}`} className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-xs font-bold">
                        {index + 1}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{item.query}</div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{
                              width: `${Math.max(
                                8,
                                Math.min(100, (item.count / Math.max(1, data?.topSearches?.[0]?.count || 1)) * 100),
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                      <Badge variant="secondary">{item.count}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Eye className="h-5 w-5" />
                En Çok İncelenen Ürünler
              </CardTitle>
              <CardDescription>Son 30 gündeki ürün detay görüntülemeleri</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <LoadingSearches />
              ) : (data?.topViewedProducts?.length ?? 0) === 0 ? (
                <EmptyState
                  compact
                  icon={<Eye className="h-7 w-7" />}
                  title="Henüz ürün görüntüleme verisi yok"
                  text="Ürün kartlarına tıklandıkça burada performans sıralaması oluşacak."
                />
              ) : (
                <div className="space-y-3">
                  {data?.topViewedProducts.map((item, index) => (
                    <div key={item.product_id} className="flex items-center justify-between gap-4 rounded-xl border p-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-black">
                          {index + 1}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{item.name || `Ürün #${item.product_id}`}</div>
                          <div className="text-xs text-muted-foreground">Ürün ID: {item.product_id}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 text-sm font-semibold">
                        {item.count}
                        <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </section>
        <div className="mt-4"><ShortageAnalyticsSection /></div>
        </details>
      </div>
    </div>
  );
}

function MetricCard({
  loading,
  title,
  value,
  helper,
  icon,
  live,
}: {
  loading: boolean;
  title: string;
  value: string | number;
  helper: string;
  icon: ReactNode;
  live?: boolean;
}) {
  return (
    <Card className="relative min-w-0 h-full overflow-hidden">

      <CardContent className="p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground 2xl:text-sm">
              {title}
              {live ? <span className="h-2 w-2 rounded-full bg-emerald-500" /> : null}
            </div>
            {loading ? <Skeleton className="mt-3 h-9 w-20" /> : <div className="mt-2 break-words text-lg font-bold tracking-tight tabular-nums 2xl:text-xl">{value}</div>}
            <div className="mt-2 text-[11px] leading-4 text-muted-foreground">{helper}</div>
          </div>
          <div className="shrink-0 rounded-lg bg-primary/10 p-1.5 text-primary [&_svg]:h-4 [&_svg]:w-4">{icon}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function EmptyState({
  icon,
  title,
  text,
  compact = false,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  compact?: boolean;
}) {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? "py-8" : "px-6 py-12"}`}>
      <div className="rounded-2xl bg-muted p-3 text-muted-foreground">{icon}</div>
      <div className="mt-3 font-semibold">{title}</div>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="h-6 w-16" />
        </div>
      ))}
    </div>
  );
}

function LoadingSearches() {
  return (
    <div className="space-y-4">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-1.5 w-full" />
          </div>
          <Skeleton className="h-6 w-10" />
        </div>
      ))}
    </div>
  );
}

const money=(n:number)=>n.toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
function SalesPerformance({rows,loading}:{rows:DashboardOverview["salesTrend"];loading:boolean}){
  const values=rows?.map(r=>({...r,label:r.date.slice(8,10)+"."+r.date.slice(5,7)}))||[];
  return <Card className="min-w-0 overflow-hidden"><CardHeader className="p-4"><CardTitle className="flex items-center gap-2 text-base"><BarChart3 className="h-5 w-5"/>Satış Performansı</CardTitle><CardDescription>Son 7 gün · Türkiye saati</CardDescription></CardHeader><CardContent className="p-3 pt-0">
    {loading?<Skeleton className="h-[200px] w-full"/>:!rows?<p className="py-16 text-center text-sm text-muted-foreground">Satış verisi alınamadı.</p>:<><div className="mb-2 flex flex-wrap gap-3 text-xs"><span className="text-blue-600">● Ciro (TL)</span><span className="text-cyan-600">● Sipariş adedi</span></div><div className="h-[200px]"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={values} margin={{top:8,right:0,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3}/><XAxis dataKey="label" tick={{fontSize:10}}/><YAxis yAxisId="revenue" width={54} tick={{fontSize:10}} tickFormatter={v=>Number(v).toLocaleString("tr-TR",{notation:"compact"})}/><YAxis yAxisId="orders" orientation="right" width={24} allowDecimals={false} tick={{fontSize:10}}/><Tooltip formatter={(value:number,name:string)=>name==="Ciro"?money(value):value}/><Area yAxisId="revenue" type="monotone" dataKey="revenue" name="Ciro" stroke="#2563eb" fill="#2563eb" fillOpacity={0.12}/><Line yAxisId="orders" type="monotone" dataKey="orders" name="Sipariş" stroke="#0891b2" strokeWidth={2} dot={{r:2}}/></ComposedChart></ResponsiveContainer></div><p className="text-[11px] text-muted-foreground">Ciro: geçerli, onaylı sipariş tutarları. Sipariş: oluşturulan geçerli siparişler.</p></>}
  </CardContent></Card>;
}
function ChannelDistribution({rows,loading}:{rows:DashboardOverview["channelSessions"];loading:boolean}){
  const values=(rows||[]).map(r=>({name:r.channel==="app"?"Mobil uygulama":"Web (tüm cihazlar)",count:r.count,color:r.channel==="app"?"#60a5fa":"#2563eb"}));
  const total=values.reduce((sum,r)=>sum+r.count,0);
  return <Card className="min-w-0 overflow-hidden"><CardHeader className="p-4"><CardTitle className="flex items-center gap-2 text-base"><Monitor className="h-5 w-5"/>Kanal Dağılımı</CardTitle><CardDescription>Bugünkü kayıtlı tekil oturumlar</CardDescription></CardHeader><CardContent className="p-3 pt-0">
  {loading?<Skeleton className="h-[200px] w-full"/>:!rows?<p className="py-16 text-center text-sm text-muted-foreground">Kanal verisi alınamadı.</p>:total===0?<p className="py-16 text-center text-sm text-muted-foreground">Bugün henüz oturum yok.</p>:<><div className="relative mx-auto h-[150px] max-w-[210px]"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={values} dataKey="count" nameKey="name" innerRadius="58%" outerRadius="84%" stroke="none">{values.map(v=><Cell key={v.name} fill={v.color}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><strong className="text-2xl tabular-nums">{total}</strong><span className="text-xs text-muted-foreground">Oturum</span></div></div>{values.map(v=><div key={v.name} className="flex items-center gap-2 py-1 text-xs"><span className="h-2 w-2 rounded-full" style={{backgroundColor:v.color}}/><span className="flex-1">{v.name}</span><strong>{v.count}</strong><span className="text-muted-foreground">%{(v.count/total*100).toLocaleString("tr-TR",{maximumFractionDigits:1})}</span></div>)}</>}
  </CardContent></Card>;
}
function StockAlerts({rows,count,loading}:{rows:DashboardOverview["lowStockProducts"];count?:number;loading:boolean}){
  return <Card className="min-w-0 overflow-hidden"><CardHeader className="border-b p-4"><CardTitle className="flex items-center justify-between gap-2 text-base"><span className="flex items-center gap-2"><Package className="h-5 w-5"/>Stok Uyarıları</span><Badge variant="secondary">{count??"—"} ürün</Badge></CardTitle><CardDescription>Stok eşiği: 5 adet veya daha büyük koli adedi</CardDescription></CardHeader><CardContent className="p-3">{loading?<LoadingRows rows={3}/>:!rows?<p className="py-8 text-center text-sm text-muted-foreground">Stok verisi alınamadı.</p>:!rows.length?<p className="py-8 text-center text-sm text-muted-foreground">Düşük stoklu ürün yok.</p>:<div className="divide-y">{rows.map(row=><Link key={row.id} href={"/urunler/"+encodeURIComponent(String(row.id))} className="flex items-center gap-2 py-2 hover:bg-muted/30"><Package className="h-4 w-4 shrink-0 text-muted-foreground"/><span className="min-w-0 flex-1 text-xs"><span className="block truncate font-medium" title={row.name}>{row.name}</span><span className="text-muted-foreground">{row.sku}</span></span><Badge variant="outline" className="border-red-200 bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200">{row.stock} adet</Badge></Link>)}</div>}<Link href="/urunler" className="mt-3 block text-right text-xs font-semibold text-primary">Ürünleri yönet →</Link></CardContent></Card>;
}
