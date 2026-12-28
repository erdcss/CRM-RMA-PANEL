import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { dailySales, withinDays, type SupplierTask } from "../../lib/supplier-data";
import type { SupplierOrder } from "../SupplierOrderDetailScreen";
import { OrderRow, orderBoxes } from "./OrdersTab";
import { Card, P, SectionTitle, count, tl, toneColors, u } from "./ui";

const sum = (list: Array<{ total: number }>) => list.reduce((n, x) => n + x.total, 0);

export function HomeTab({ orders, tasks, ready, onTask, onOrder, onOrders }: {
  orders: SupplierOrder[] | null; tasks: SupplierTask[]; ready: boolean;
  onTask: (task: SupplierTask) => void; onOrder: (order: SupplierOrder) => void; onOrders: () => void;
}) {
  const list = orders || [];
  const days = dailySales(list, 14);
  const week = sum(days.slice(7)), before = sum(days.slice(0, 7));
  const recent = list.filter(o => withinDays(o.created_at, 7));
  const boxes = recent.reduce((n, o) => n + (orderBoxes(o) || 0), 0);
  const top = Math.max(1, ...days.map(d => d.total));
  return <>
    <View style={h.hero}>
      <Text style={h.caption}>Son 7 gün satış</Text>
      <Text style={h.big} numberOfLines={1} adjustsFontSizeToFit>{orders ? tl(week) : "—"}</Text>
      <Text style={h.sub}>{orders ? count(recent.length) + " sipariş, " + count(boxes) + " koli" : "Siparişler yükleniyor"}</Text>
      <View style={h.bars} accessible accessibilityLabel={"Son 14 günün satışı. Bu hafta " + tl(week) + ", önceki hafta " + tl(before)}>
        {days.map((d, i) => <View key={d.day} style={h.slot}>
          <View style={[h.bar, { height: Math.max(3, Math.round(d.total / top * 52)) }, i >= 7 ? h.barNow : null, !d.total && h.barZero]} />
        </View>)}
      </View>
      <View style={h.legend}>
        <Text style={h.legendText}>Önceki 7 gün: {orders ? tl(before) : "—"}</Text>
        <Text style={[h.legendText, h.legendNow]}>Bu 7 gün</Text>
      </View>
    </View>
    <View style={h.body}>
      <SectionTitle>Yapılacaklar</SectionTitle>
      <Card style={u.list}>
        {tasks.map((task, i) => {
          const c = toneColors[task.tone];
          return <TouchableOpacity key={task.key} accessibilityRole="button" onPress={() => onTask(task)} style={[h.task, i > 0 && u.divider]}>
            <View style={[h.taskIcon, { backgroundColor: c.bg }]}>
              <Ionicons name={task.tone === "info" ? "add" : "alert"} size={20} color={c.fg} /></View>
            <View style={u.flex}><Text style={u.title}>{task.title}</Text><Text style={u.meta}>{task.detail}</Text></View>
            <Ionicons name="chevron-forward" size={18} color={P.soft} />
          </TouchableOpacity>;
        })}
        {!tasks.length ? <View style={h.task}>
          <View style={[h.taskIcon, { backgroundColor: ready ? P.goodSoft : P.bg }]}>
            <Ionicons name={ready ? "checkmark" : "time-outline"} size={20} color={ready ? P.good : P.soft} /></View>
          <View style={u.flex}><Text style={u.title}>{ready ? "Bekleyen işiniz yok" : "Kontrol ediliyor"}</Text>
            <Text style={u.meta}>{ready ? "Stoklarınız ve ürünleriniz yolunda." : "Ürün ve mağaza bilgileri alınıyor."}</Text></View>
        </View> : null}
      </Card>
      <SectionTitle action={list.length > 3 ? "Tümünü gör" : undefined} onAction={onOrders}>Son siparişler</SectionTitle>
      <Card style={u.list}>
        {list.slice(0, 3).map((order, i) => <OrderRow key={String(order.id)} order={order} divider={i > 0} onPress={() => onOrder(order)} />)}
        {!list.length ? <View style={h.none}><Text style={u.title}>{orders ? "Henüz sipariş yok" : "Siparişler yükleniyor"}</Text>
          {orders ? <Text style={u.meta}>Ödemesi onaylanan siparişler burada görünür.</Text> : null}</View> : null}
      </Card>
    </View>
  </>;
}
const h = StyleSheet.create({
  hero: { backgroundColor: P.ink, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 18 },
  caption: { color: P.onInkSoft, fontSize: 14 },
  big: { color: P.onInk, fontSize: 40, fontWeight: "900", letterSpacing: -1, marginTop: 2, fontVariant: ["tabular-nums"] },
  sub: { color: P.onInk, fontSize: 15, fontWeight: "600", marginTop: 2 },
  bars: { flexDirection: "row", alignItems: "flex-end", height: 56, gap: 5, marginTop: 18 },
  slot: { flex: 1, justifyContent: "flex-end", height: 56 },
  bar: { borderRadius: 3, backgroundColor: "#4A5D78" }, barNow: { backgroundColor: P.yellow }, barZero: { opacity: 0.45 },
  legend: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  legendText: { color: P.onInkSoft, fontSize: 12 }, legendNow: { color: P.yellow, fontWeight: "700" },
  body: { paddingHorizontal: 16, paddingBottom: 28 },
  task: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 66, paddingHorizontal: 14, paddingVertical: 11 },
  taskIcon: { width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  none: { padding: 16, gap: 3 },
});
