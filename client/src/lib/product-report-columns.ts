import type { Metric, ProductRow } from "@shared/product-report";

export const count = (value: number) => value.toLocaleString("tr-TR", { maximumFractionDigits: 3 });
export const money = (value: number) => value.toLocaleString("tr-TR", { style: "currency", currency: "TRY" });
export const duration = (seconds: number) =>
  !seconds ? "0 sn" : seconds < 60 ? seconds + " sn" : seconds < 3600 ? Math.round(seconds / 60) + " dk" : (seconds / 3600).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " sa";
export const conversion = (row: Pick<ProductRow, "views" | "soldOrders">) =>
  row.views > 0 ? "%" + (row.soldOrders / row.views * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) : "—";

export type Column = { key: Metric | "stock" | "conversion"; label: string; help?: string };
export const GROUPS: { id: string; label: string; columns: Column[] }[] = [
  { id: "interest", label: "Göz atma ve sepet", columns: [
    { key: "views", label: "Görüntüleme" }, { key: "visitors", label: "Ziyaretçi", help: "Web ziyaretçisi + mobil müşteri" },
    { key: "seconds", label: "İnceleme süresi" }, { key: "cartAdds", label: "Sepete ekleme", help: "Müşteri başına günde bir kez" },
    { key: "cartCustomers", label: "Sepete ekleyen" }, { key: "inCartBoxes", label: "Şu an sepette (koli)", help: "Tarih aralığından bağımsız" },
    { key: "favorites", label: "Favori" }, { key: "stockAlerts", label: "Stok bildirimi" },
  ] },
  { id: "sales", label: "Satın alma ve sipariş durumu", columns: [
    { key: "soldOrders", label: "Satış siparişi" }, { key: "buyers", label: "Alıcı" }, { key: "soldUnits", label: "Satılan adet" },
    { key: "revenue", label: "B2B ciro" }, { key: "conversion", label: "Dönüşüm", help: "Satış siparişi / görüntüleme" },
    { key: "pendingOrders", label: "Ödeme bekleyen" }, { key: "failedOrders", label: "Ödenmeyen" }, { key: "cancelledOrders", label: "İptal" },
  ] },
  { id: "returns", label: "Sevk ve iade", columns: [
    { key: "preparingOrders", label: "Hazırlanıyor" }, { key: "shippedOrders", label: "Sevk edildi" }, { key: "cancelRequested", label: "İptal talebi" },
    { key: "returnRequests", label: "İade talebi" }, { key: "returnPending", label: "Bekleyen iade" }, { key: "returnApproved", label: "Onaylanan iade" },
    { key: "returnRejected", label: "Reddedilen iade" }, { key: "returnedUnits", label: "Teslim alınan iade (adet)" },
  ] },
  { id: "store", label: "Mağaza ve stok", columns: [
    { key: "storeSoldQty", label: "Mağaza satışı" }, { key: "storeRevenue", label: "Mağaza ciro" }, { key: "storeReturnQty", label: "Satış iadesi" },
    { key: "purchaseQty", label: "Alış" }, { key: "purchaseReturnQty", label: "Alış iadesi" }, { key: "stock", label: "Güncel stok" },
  ] },
];

export function cell(row: ProductRow, key: Column["key"]) {
  if (key === "conversion") return conversion(row);
  if (key === "stock") return row.stock === null ? "—" : count(row.stock);
  if (key === "revenue" || key === "storeRevenue") return money(row[key]);
  if (key === "seconds") return duration(row.seconds);
  return count(row[key]);
}
export function sortValue(row: ProductRow, key: Column["key"]) {
  if (key === "conversion") return row.views ? row.soldOrders / row.views : -1;
  if (key === "stock") return row.stock ?? -Infinity;
  return row[key];
}
