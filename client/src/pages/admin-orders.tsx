import { useQuery } from "@tanstack/react-query";
import {FULFILLMENT_LABELS,fulfillmentStatus} from "@shared/b2b-order-fulfillment";
import { useState } from "react";
import { Link, useSearch } from "wouter";
import AdminOrderDetail from "@/pages/admin-order-detail";
import {DukkanB2BReturns} from "@/components/dukkan-b2b-order-accounting";
import { ChevronRight, Clock3, ShoppingCart } from "lucide-react";
import AdminPendingCarts from "@/components/admin-pending-carts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Order = {
  id: string | number;
  order_number?: string | null;
  customer_email?: string | null;
  status?: string | null;
  fulfillment_status?: string | null;
  fulfillment_updated_at?: string | null;
  item_count?: number | null;
  total_amount?: string | number | null;
  payment_method?: string | null;
  payment_status?: string | null;
  shipping_method?: string | null;
  card_last4?: string | null;
  created_at?: string | null;
};
async function loadOrders(payment: "paid" | "bank_review"): Promise<Order[]> {
  const response = await fetch(`/api/admin/orders?payment=${payment}`, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new Error("Siparişler alınamadı");
  return response.json();
}
function money(value: number) {
  return value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
}
function statusLabel(value?: string | null) {
  const labels: Record<string, string> = {
    paid: "Ödendi", paid_stock_review: "Ödendi · stok kontrolü", payment_pending: "Ödeme bekliyor",
    awaiting_bank_transfer: "Havale bekleniyor", awaiting_bank_confirmation: "Havale kontrol ediliyor",
    cancel_requested: "İptal talebi", completed: "Tamamlandı", cancelled: "İptal edildi",
  };
  return labels[String(value || "")] || value || "İşlemde";
}
function paymentStatusLabel(value?: string | null) {
  const labels: Record<string,string> = {
    pending:"Havale bekleniyor",
    customer_reported_paid:"Müşteri ödemeyi bildirdi · kontrol bekliyor",
    bank_confirmed:"Ödeme onaylandı",
    SUCCESS:"Ödeme alındı",
    FAILURE:"Ödeme başarısız",
  };
  return labels[String(value || "")] || "Kontrol bekliyor";
}
function deliveryLabel(method?: string | null) {
  switch (method) {
    case "cargo": return "PTT Kargo";
    case "freight": return "Ambar / Nakliye";
    case "pickup": return "Mağazadan Teslim";
    default: return "Teslimat belirtilmemiş";
  }
}
export default function AdminOrders({storeId,onInvoiceCreated}:{storeId?:string;onInvoiceCreated?:(id:string)=>void}={}) {
  const search=useSearch();
  const selectedOrder=storeId?new URLSearchParams(search).get("orderId"):null;
  const orderBase=storeId?"/dukkan?tab=orders&storeId="+encodeURIComponent(storeId):"/siparisler";
  const [query,setQuery]=useState("");
  const [section,setSection]=useState<"orders"|"bank_review"|"pending"|"returns">(()=>{
    const tab=typeof window!=="undefined"?new URLSearchParams(window.location.search).get("tab"):null;
    return tab==="pending"?"pending":tab==="bank_review"?"bank_review":"orders";
  });
  const payment=section==="bank_review"?"bank_review":"paid";
  const { data = [], isLoading, isError, refetch } = useQuery<Order[]>({
    queryKey: ["/api/admin/orders",payment],
    queryFn: ()=>loadOrders(payment),
    enabled:section!=="pending"&&section!=="returns",
  });
  const visible=data.filter(order=>[order.order_number,order.customer_email,order.id].some(value=>String(value??"").toLocaleLowerCase("tr-TR").includes(query.trim().toLocaleLowerCase("tr-TR"))));
  if(selectedOrder&&storeId)return <AdminOrderDetail orderId={selectedOrder} backHref={orderBase} storeId={storeId} onInvoiceCreated={onInvoiceCreated}/>;
  return <div className={storeId?"min-w-0 text-[#18385b]":"h-full overflow-y-auto bg-muted/20"}>
    <div className={storeId?"space-y-4":"mx-auto max-w-7xl p-5 sm:p-8"}>
      <div className="mb-6 flex items-start gap-3">
        <ShoppingCart className="mt-1 h-6 w-6" />
        <div className="flex-1">
          <h1 className="text-2xl font-black tracking-tight">{storeId?"Çalışkan B2B Siparişleri":"Siparişler"}</h1>
          <p className="text-sm text-muted-foreground">
            Tahsilatı doğrulanan kredi kartı ve Havale/EFT siparişlerini yönetin. Bildirilen havaleler ayrı sekmede kontrol edilir.
          </p>
        </div>
        {section!=="returns"&&section!=="pending"&&<Button variant="outline" size="sm" onClick={() => void refetch()}>Yenile</Button>}
      </div>
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Sipariş ekranı bölümleri">
        <Button role="tab" aria-selected={section==="orders"} variant={section==="orders"?"default":"outline"}
          onClick={()=>setSection("orders")}><ShoppingCart className="mr-2 h-4 w-4"/>Verilen Siparişler</Button>
        <Button role="tab" aria-selected={section==="bank_review"} variant={section==="bank_review"?"default":"outline"}
          onClick={()=>setSection("bank_review")}><Clock3 className="mr-2 h-4 w-4"/>Banka Onayı Bekleyenler</Button>
        <Button role="tab" aria-selected={section==="pending"} variant={section==="pending"?"default":"outline"}
          onClick={()=>setSection("pending")}><Clock3 className="mr-2 h-4 w-4"/>Sepette Bekleyen Ürünler</Button>
        {storeId&&<Button role="tab" aria-selected={section==="returns"} variant={section==="returns"?"default":"outline"} onClick={()=>setSection("returns")}>B2B İadeleri</Button>}
      </div>
      {section!=="pending"&&section!=="returns"&&<div className="flex flex-wrap items-center gap-3"><input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Sipariş numarası veya müşteri ara" aria-label="Sipariş ara" className="min-w-[220px] flex-1 rounded-xl border border-[#dbe5f0] bg-white px-3 py-2.5 text-sm"/><span className="text-xs font-semibold text-slate-500">{visible.length} sipariş</span></div>}
      {section==="returns"&&storeId?<DukkanB2BReturns storeId={storeId}/>:section==="pending"?<AdminPendingCarts/>:<div className="overflow-hidden rounded-2xl border bg-background">
        {isLoading ? <div className="p-8 text-sm text-muted-foreground">Siparişler yükleniyor…</div>
        : isError ? <div className="p-8 text-sm text-destructive">Siparişler yüklenemedi. Yeniden deneyin.</div>
        : visible.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground">{section==="bank_review"?"Banka onayı bekleyen havale bildirimi bulunmuyor.":"Ödemesi doğrulanmış sipariş bulunmuyor."}</div>
        : <div className="divide-y">
            {visible.map(order => (
              <Link key={String(order.id)} href={storeId?orderBase+"&orderId="+encodeURIComponent(String(order.id)):`/siparisler/${encodeURIComponent(String(order.id))}`}
                className="block px-4 py-4 transition-colors hover:bg-[#f1f7ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{order.order_number || `#${order.id}`}</span>
                      <Badge variant="secondary" className={["paid","paid_stock_review"].includes(String(order.status || "").trim().toLowerCase()) ? "border-transparent bg-green-600 text-white hover:bg-green-600" : undefined}>{statusLabel(order.status)}</Badge>
                      {fulfillmentStatus(order)&&<Badge variant="outline" className={fulfillmentStatus(order)==="cancelled"?"border-red-200 bg-red-50 text-red-700":fulfillmentStatus(order)==="shipped"?"border-emerald-200 bg-emerald-50 text-emerald-800":"border-amber-200 bg-amber-50 text-amber-800"}>{FULFILLMENT_LABELS[fulfillmentStatus(order)!]}</Badge>}
                      {order.payment_method === "bank_transfer" &&
                        order.status === "awaiting_bank_confirmation" &&
                        order.payment_status === "customer_reported_paid" ? (
                          <Badge variant="destructive">Banka kontrolü bekliyor</Badge>
                        ) : null}
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground">{order.customer_email || "Müşteri"}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {deliveryLabel(order.shipping_method)} · {Number(order.item_count || 0)} adet ·{" "}
                      {order.created_at ? new Date(order.created_at).toLocaleString("tr-TR") : "—"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {order.payment_method === "card" ? "Kart" : order.payment_method === "bank_transfer" ? "Havale / EFT" : "Ödeme yöntemi belirtilmemiş"}
                      {order.payment_status ? ` · ${paymentStatusLabel(order.payment_status)}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-black">{money(Number(order.total_amount || 0))}</div>
                    <div className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">Detaylar <ChevronRight className="h-4 w-4" /></div>
                  </div>
                </div>
              </Link>
            ))}
          </div>}
      </div>}
    </div>
  </div>;
}
