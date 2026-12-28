import { useMemo, useState } from "react";
import { Alert, Linking, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { apiFetch } from "../../lib/api";
import { deliveryLabel, normalizeOrderLine, orderNumberValue, paymentLabel, sumKnown } from "../../lib/order-detail-data";
import { withinDays } from "../../lib/supplier-data";
import { shortDate } from "../../ui/theme";
import type { SupplierOrder } from "../SupplierOrderDetailScreen";
import { BoxCount, Btn, Card, Chips, Empty, P, SearchBox, SectionTitle, Sheet, Tag, Thumb, count, errorText, tl, u } from "./ui";

export const orderNo = (o: SupplierOrder) => o.order_number || "#CB" + o.order_id;
const lines = (o: SupplierOrder) => (Array.isArray(o.items) ? o.items : []).map(item => ({ ...item, ...normalizeOrderLine(item) }));
export const orderBoxes = (o: SupplierOrder) => sumKnown(lines(o).map(l => l.boxes));

export function OrderRow({ order, divider, onPress }: { order: SupplierOrder; divider?: boolean; onPress: () => void }) {
  const items = lines(order);
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={"Sipariş " + orderNo(order) + ", detayı aç"}
    onPress={onPress} style={[o.row, divider && u.divider]}>
    <BoxCount boxes={orderBoxes(order)} />
    <View style={u.flex}>
      <Text style={u.title} numberOfLines={1}>{order.customer_company || orderNo(order)}</Text>
      <Text style={u.meta} numberOfLines={1}>{items[0]?.name || "Ürün"}{items.length > 1 ? " ve " + (items.length - 1) + " ürün daha" : ""}</Text>
      <Text style={u.meta} numberOfLines={1}>{shortDate(order.created_at)}</Text>
    </View>
    <Text style={u.amount}>{tl(order.subtotal)}</Text>
  </TouchableOpacity>;
}

type Range = "all" | "today" | "week" | "month";
export function OrdersTab({ orders, onOrder }: { orders: SupplierOrder[] | null; onOrder: (o: SupplierOrder) => void }) {
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<Range>("all");
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    const days = range === "today" ? 1 : range === "week" ? 7 : range === "month" ? 30 : 0;
    return (orders || []).filter(x => (!days || withinDays(x.created_at, days)) && (!needle ||
      [x.order_number, x.order_id, x.customer_company, ...(x.items || []).flatMap(i => [i.name, i.sku])]
        .some(v => String(v ?? "").toLocaleLowerCase("tr-TR").includes(needle))));
  }, [orders, query, range]);
  const boxes = visible.reduce((n, x) => n + (orderBoxes(x) || 0), 0);
  const total = visible.reduce((n, x) => n + (orderNumberValue(x.subtotal) || 0), 0);
  return <View style={u.content}>
    <SearchBox value={query} onChange={setQuery} placeholder="Sipariş no, firma veya ürün ara" />
    <Chips value={range} onChange={setRange} items={[
      { key: "all", label: "Tümü" }, { key: "today", label: "Bugün" }, { key: "week", label: "7 gün" }, { key: "month", label: "30 gün" }]} />
    {visible.length ? <>
      <View style={o.sum}><Text style={u.title}>{count(visible.length)} sipariş, {count(boxes)} koli</Text><Text style={u.amount}>{tl(total)}</Text></View>
      <Card style={u.list}>{visible.map((x, i) => <OrderRow key={String(x.id)} order={x} divider={i > 0} onPress={() => onOrder(x)} />)}</Card>
    </> : <Empty icon="receipt-outline" title={!orders ? "Siparişler yükleniyor" : query || range !== "all" ? "Eşleşen sipariş yok" : "Henüz sipariş yok"}
      text={!orders ? "Birkaç saniye sürebilir." : query || range !== "all" ? "Aramayı veya tarih aralığını değiştirin." : "Ödemesi onaylanan siparişler burada görünür."} />}
  </View>;
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={o.info}><Text style={[u.meta, o.infoLabel]}>{label}</Text><Text style={[u.body, u.flex, o.infoValue]} selectable>{value}</Text></View>;
}
export function OrderSheet({ order, onClose }: { order: SupplierOrder; onClose: () => void }) {
  const [variant, setVariant] = useState<"standard" | "simple">("standard");
  const [busy, setBusy] = useState<"" | "open" | "share">("");
  const items = lines(order);
  async function pdf(action: "open" | "share") {
    if (busy) return;
    setBusy(action);
    try {
      const { url } = await apiFetch<{ url: string }>("/api/marketplace/seller/orders/" + encodeURIComponent(String(order.id)) + "/pdf-link",
        { method: "POST", body: JSON.stringify({ variant }) });
      const target = new URL(url);
      if (target.protocol !== "https:" || target.hostname !== "admin.ecalisgan.com" ||
        !/^\/api\/marketplace\/seller\/orders\/pdf\/[0-9a-f]{64}$/.test(target.pathname)) throw new Error("PDF bağlantısı doğrulanamadı.");
      if (action === "open") await Linking.openURL(target.toString());
      else await Share.share({ title: "Sipariş " + orderNo(order), message: "Sipariş " + orderNo(order) + "\n" + target.toString() });
    } catch (e) { Alert.alert("PDF hazırlanamadı", errorText(e, "Bağlantınızı kontrol edip yeniden deneyin.")); }
    finally { setBusy(""); }
  }
  return <Sheet title={orderNo(order)} onClose={onClose} footer={<View style={o.actions}>
    <View style={u.flex}><Btn title="PDF aç" icon="document-text-outline" busy={busy === "open"} disabled={!!busy} onPress={() => void pdf("open")} /></View>
    <View style={u.flex}><Btn title="Paylaş" kind="plain" icon="share-outline" busy={busy === "share"} disabled={!!busy} onPress={() => void pdf("share")} /></View>
  </View>}>
    <ScrollView contentContainerStyle={u.content}>
      <Card style={o.head}>
        <BoxCount boxes={orderBoxes(order)} />
        <View style={u.flex}><Tag tone="good">Ödemesi onaylandı</Tag><Text style={[u.meta, { marginTop: 5 }]}>{shortDate(order.created_at)}</Text></View>
        <Text style={o.total} numberOfLines={1} adjustsFontSizeToFit>{tl(order.subtotal)}</Text>
      </Card>
      <SectionTitle>{"Hazırlanacak ürünler (" + items.length + ")"}</SectionTitle>
      <Card style={u.list}>
        {items.map((item, i) => <View key={String(item.productId ?? "x") + i} style={[o.item, i > 0 && u.divider]}>
          <Thumb uri={item.image} />
          <View style={u.flex}>
            <Text style={u.title}>{item.name || "Ürün adı yok"}</Text>
            <Text style={u.meta}>{item.sku || "Stok kodu yok"}</Text>
            <Text style={[u.body, { marginTop: 4, fontWeight: "700" }]}>{count(item.boxes)} koli × {count(item.unitsPerBox)} = {count(item.totalUnits)} adet</Text>
            <View style={o.price}><Text style={u.meta}>Birim {tl(item.price, true)}</Text><Text style={u.amount}>{tl(item.total, true)}</Text></View>
          </View>
        </View>)}
        {!items.length ? <Text style={[u.meta, { padding: 16 }]}>Bu siparişte ürün kaydı bulunamadı.</Text> : null}
      </Card>
      <SectionTitle>Teslimat ve ödeme</SectionTitle>
      <Card>
        {order.customer_company ? <Info label="Firma" value={order.customer_company} /> : null}
        {order.delivery_address ? <Info label="Adres" value={order.delivery_address} /> : null}
        <Info label="Teslimat" value={deliveryLabel(order.delivery_mode)} />
        <Info label="Ödeme" value={paymentLabel(order.payment_method)} />
      </Card>
      <SectionTitle>PDF biçimi</SectionTitle>
      <Chips value={variant} onChange={setVariant} items={[{ key: "standard", label: "Detaylı belge" }, { key: "simple", label: "Sade ürün listesi" }]} />
      <Text style={u.meta}>PDF sipariş özetidir, fatura yerine geçmez. Müşterinin telefonu ve e-postası paylaşılmaz.</Text>
    </ScrollView>
  </Sheet>;
}
const o = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, minHeight: 80 },
  sum: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 }, total: { color: P.text, fontSize: 20, fontWeight: "900", maxWidth: "42%", fontVariant: ["tabular-nums"] },
  item: { flexDirection: "row", gap: 12, padding: 14 }, price: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4 },
  info: { flexDirection: "row", gap: 12, paddingVertical: 7 }, infoLabel: { width: 76, lineHeight: 20 }, infoValue: { fontWeight: "600" },
  actions: { flexDirection: "row", gap: 10 },
});
