import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { apiRead, peekBusinessRead, BUSINESS_ORDERS_PATH } from "../lib/api";
import type { AdminOrder } from "../types";
import { C, money, shortDate, statusMeta } from "../ui/theme";
import { Badge, EmptyState, PageHeader } from "./common";
import { classifyBusinessOrder, type BusinessOrderFilter } from "../lib/business-order-filter";
import { orderImageUri } from "../lib/order-image";
import { normalizeOrderLine, sumKnown, paymentLabel, deliveryLabel, orderNumberValue } from "../lib/order-detail-data";

export function OrdersScreen({
  onOpenOrder, filter, onFilterChange,
}: {
  onOpenOrder: (id: string) => void;
  filter: BusinessOrderFilter;
  onFilterChange: (filter: BusinessOrderFilter) => void;
}) {
  const [orders, setOrders] = useState<AdminOrder[]>(() => (peekBusinessRead<AdminOrder[]>(BUSINESS_ORDERS_PATH) ?? []));
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(() => peekBusinessRead<AdminOrder[]>(BUSINESS_ORDERS_PATH) === undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (force = false) => {
    setError("");
    try {
      const result = await apiRead<AdminOrder[]>(BUSINESS_ORDERS_PATH, force);
      setOrders(Array.isArray(result) ? result : []);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Siparişler alınamadı");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => orders.reduce((acc,order)=>{const group=classifyBusinessOrder(order);if(group)acc[group]++;return acc;},{approved:0,bank_pending:0}),[orders]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    return orders.filter((order) => {
      if (classifyBusinessOrder(order)!==filter) return false;
      if (!needle) return true;
      const billing = order.billing_details || {};
      const shipping = order.shipping_address || {};
      const haystack = [
        order.order_number,
        order.customer_email,
        billing.companyName,
        billing.recipient,
        shipping.recipient,
        ...(Array.isArray(order.items)?order.items.flatMap(item=>[item.name,item.title,item.sku]):[]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("tr-TR");
      return haystack.includes(needle);
    });
  }, [orders, query, filter]);

  return (
    <FlatList
      data={loading ? [] : filtered}
      keyExtractor={(order) => String(order.id)}
      initialNumToRender={8}
      maxToRenderPerBatch={8}
      windowSize={7}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={() => <View style={{height: 10}} />}
      style={s.page}
      contentContainerStyle={s.content}
      refreshControl={
        <RefreshControl
          tintColor={C.text}
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load(true);
          }}
        />
      }
      ListHeaderComponent={<>
      <PageHeader
        title="Siparişler"
        subtitle="Siparişleri durumuna göre görüntüleyin."
      />

      <View style={s.searchRow}>
        <View style={s.searchBox}>
          <Text style={s.searchIcon}>⌕</Text>
          <TextInput
            style={s.searchInput}
            placeholder="Sipariş no, firma veya ürün ara..."
            placeholderTextColor={C.muted}
            value={query}
            onChangeText={setQuery}
          />
        </View>
      </View>

      <View style={s.stats} accessibilityRole="tablist">
        {([{key:"approved",label:"Onaylanan",color:C.green},{key:"bank_pending",label:"Banka Onayı Bekleyen",color:C.orange}] as const).map(option=>{
          const selected=filter===option.key;
          return <TouchableOpacity key={option.key} accessibilityRole="tab" accessibilityState={{selected}}
            accessibilityLabel={option.label+" ("+counts[option.key]+")"} activeOpacity={0.8}
            onPress={()=>{onFilterChange(option.key);void load(true);}}
            style={[s.filterButton,selected&&{borderColor:option.color,backgroundColor:option.key==="approved"?C.greenSoft:C.orangeSoft}]}>
            <Text style={[s.filterLabel,selected&&{color:option.color}]}>{option.label}</Text>
            <Text style={[s.filterCount,{color:option.color}]}>{counts[option.key]}</Text>
          </TouchableOpacity>;
        })}
      </View>

      {error ? <Text style={s.error}>{error}</Text> : null}

      </>}
      ListEmptyComponent={loading ? (
        <ActivityIndicator color={C.blue} size="large" style={s.loader} />
      ) : !error ? (
        <EmptyState title={filter==="bank_pending"?"Banka onayı bekleyen sipariş yok":"Onaylanan sipariş bulunamadı"} text={query.trim()?"Aramanıza uygun sipariş bulunamadı.":filter==="bank_pending"?"Ödeme bildirimini yapan ve banka kontrolü bekleyen siparişler burada görünür.":"Henüz onaylanmış bir sipariş bulunmuyor."} />
      ) : null}
      renderItem={({item: order}) => {
            const meta = classifyBusinessOrder(order)==="bank_pending"?{label:"Banka onayı bekliyor",fg:C.orange,bg:C.orangeSoft}:statusMeta(order.status);
            const billing = order.billing_details || {};
            const shipping = order.shipping_address || {};
            const customer =
              billing.companyName ||
              billing.recipient ||
              shipping.recipient ||
              order.customer_email ||
              "Müşteri";
            const items = Array.isArray(order.items) ? order.items : [];
            const firstImage =
              orderImageUri(items[0]?.image);
            const quantities=items.map(normalizeOrderLine);
            const unitCount=sumKnown(quantities.map(item=>item.totalUnits))??orderNumberValue(order.item_count);
            const boxCount=sumKnown(quantities.map(item=>item.boxes));

            return (
              <TouchableOpacity
                key={String(order.id)}
                style={s.card}
                activeOpacity={0.76}
                onPress={() => onOpenOrder(String(order.id))}
              >
                <View style={s.cardTop}>
                  <View style={s.cardTitleBlock}>
                    <Text style={s.orderNo}>{order.order_number || `#${order.id}`}</Text>
                    <Text style={s.orderDate}>{shortDate(order.created_at)}</Text>
                  </View>
                  <View style={{maxWidth:"37%",flexShrink:1}}><Badge label={meta.label} fg={meta.fg} bg={meta.bg} /></View>
                </View>

                <View style={s.cardBody}>
                  <View style={s.thumbRow}>
                    {firstImage ? (
                      <Image source={{ uri: firstImage }} style={s.thumb as import("react-native").ImageStyle} resizeMode="cover" />
                    ) : (
                      <View style={s.thumbFallback}><Text style={s.thumbFallbackText}>B2B</Text></View>
                    )}
                    {items.length>1?<View style={s.itemCount}>
                      <Text style={s.itemCountText}>+{items.length-1}</Text>
                    </View>:null}
                  </View>

                  <View style={s.customerBlock}>
                    <Text style={s.customer}>{customer}</Text>
                    <Text style={s.customerSub}>{items.length} çeşit · {unitCount??"—"} adet{boxCount!==null?" · "+boxCount+" koli":""}</Text>
                    <Text style={s.customerSub}>{deliveryLabel(order.shipping_method)}</Text>
                  </View>

                  <View style={s.amountBlock}>
                    <Text style={s.amount}>{orderNumberValue(order.total_amount)===null?"—":money(order.total_amount)}</Text>
                    <Text style={s.payment}>
                      {paymentLabel(order.payment_method)}
                    </Text>
                  </View>
                  <Text style={s.chevron}>›</Text>
                </View>
              </TouchableOpacity>
            );
      }}
    />
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  content: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 118 },
  searchRow: { flexDirection: "row", gap: 10, marginBottom: 14 },
  searchBox: {
    flex: 1,
    minHeight: 56,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.panel,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  searchIcon: { color: C.text2, fontSize: 24, marginRight: 10 },
  searchInput: { flex: 1, color: C.text, fontSize: 14, fontWeight: "400" },
  stats: { flexDirection: "row", gap: 8, marginBottom: 12 },
  filterButton:{flex:1,minWidth:0,minHeight:52,borderWidth:1,borderColor:C.line,backgroundColor:C.panel,borderRadius:13,padding:9,flexDirection:"row",alignItems:"center",gap:7},
  filterLabel:{flex:1,minWidth:0,color:C.text2,fontSize:12,fontWeight:"700"},
  filterCount:{fontSize:17,fontWeight:"800"},
  error: { color: C.red, marginBottom: 14 },
  loader: { marginTop: 30 },
  list: { gap: 10 },
  card: {
    borderRadius: 15,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.panel,
    padding: 10,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  cardTitleBlock: { flex: 1, minWidth:0, paddingRight: 6 },
  orderNo: { color: C.text, fontSize: 16, fontWeight: "600", letterSpacing: -0.3 },
  orderDate: { color: C.muted, fontSize: 11, marginTop: 5 },
  cardBody: { flexDirection: "row", alignItems: "center", marginTop: 10 },
  thumbRow: { flexDirection: "row", alignItems: "center" },
  thumb: { width: 40, height: 40, borderRadius: 14, backgroundColor: C.panel2 },
  thumbFallback: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbFallbackText: { color: C.text2, fontSize: 10, fontWeight: "700" },
  itemCount: {
    width: 40,
    height: 40,
    marginLeft: -8,
    borderRadius: 12,
    backgroundColor: "#1B232D",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: C.line,
  },
  itemCountText: { color: C.text2, fontSize: 12, fontWeight: "600" },
  customerBlock: { flex: 1, minWidth: 0, paddingHorizontal: 7 },
  customer: { color: C.text, fontSize: 14, fontWeight: "600" },
  customerSub: { color: C.muted, fontSize: 10, marginTop: 4 },
  amountBlock: { maxWidth:"40%",flexShrink:1,alignItems: "flex-end" },
  amount: { color: C.text, fontSize: 15, fontWeight: "600" },
  payment: { color: C.muted, fontSize: 10, marginTop: 5 },
  chevron: { color: C.text2, fontSize: 27, marginLeft: 10 },
});
