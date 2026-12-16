import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import {
  ActivityIndicator,
  Image,
  AppState,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { BusinessAuthUser } from "../lib/auth";
import { apiRead, peekBusinessRead, BUSINESS_PRODUCTS_PATH } from "../lib/api";
import type { DashboardOverview } from "../types";
import { C, money, statusMeta, isApprovedBusinessOrder } from "../ui/theme";
import { Badge, EmptyState, SectionTitle } from "./common";
import { orderImageUri } from "../lib/order-image";
type IconName = ComponentProps<typeof Ionicons>["name"];


export function DashboardScreen({
  user,
  onOrders,
  onOpenOrder,
  onSupport,
  onProducts,
  onCustomers,
  onModule,
}: {
  user: BusinessAuthUser | null;
  onOrders: () => void;
  onOpenOrder: (id:string)=>void;
  onSupport: () => void;
  onProducts: () => void;
  onCustomers: () => void;
  onModule: (slug: string) => void;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const compact = windowWidth < 375;
  const [data, setData] = useState<DashboardOverview | null>(() => peekBusinessRead<DashboardOverview>("/api/admin/dashboard-overview") ?? null);
  const [loading, setLoading] = useState(() => peekBusinessRead<DashboardOverview>("/api/admin/dashboard-overview") === undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (force = false) => {
    setError("");
    try {
      setData(await apiRead<DashboardOverview>("/api/admin/dashboard-overview", force));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Dashboard verileri alınamadı");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (AppState.currentState === "active") void load(true); }, 15000);
    return () => clearInterval(timer);
  }, [load]);

  const prefetched = useRef(false);
  useEffect(() => {
    if (!data || prefetched.current || !["admin","super_admin"].includes(user?.role || "")) return;
    const timer = setTimeout(() => {
      prefetched.current = true;
      void apiRead(BUSINESS_PRODUCTS_PATH).catch(() => undefined);
    }, 500);
    return () => clearTimeout(timer);
  }, [data, user?.role]);

  const approvedOrders = (data?.recentApprovedOrders ?? data?.recentOrders ?? [])
    .filter((order) => isApprovedBusinessOrder(order.status))
    .slice(0, 4);

  const name =
    user?.username && user.username !== "admin"
      ? user.username
      : user?.email?.split("@")[0] || "Yönetici";

  return (
    <ScrollView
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
    >
      <View style={s.hero}>
        <View style={s.topRow}>
          <View style={s.brandBlock}>
            <Text style={[s.brand, compact && s.brandCompact]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
              Çalışkan <Text style={s.brandLight}>Business</Text>
            </Text>
            <Text style={s.welcome} numberOfLines={1}>Merhaba, {name}</Text>
          </View>
          <View style={s.userPill}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{name.slice(0, 1).toUpperCase()}</Text>
            </View>
            {!compact && (
              <View style={s.userDetails}>
                <Text style={s.userTitle} numberOfLines={1}>Yönetici</Text>
                <Text style={s.userSub} numberOfLines={1}>Çalışkan B2B</Text>
              </View>
            )}
          </View>
        </View>
        <View style={s.heroCopy}>

          <Text style={[s.heroTitle, compact && s.heroTitleCompact]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
            Yönetim merkezi
          </Text>

        </View>
      </View>

      {error ? <Text style={s.error}>{error}</Text> : null}

      {loading ? (
        <ActivityIndicator color={C.blue} size="large" style={{ marginTop: 28 }} />
      ) : (
        <>
          <View style={s.grid}>
            <MetricCard
              icon="people-outline"
              title="Toplam Canlı"
              value={data?.liveUsers ?? 0}
              note="Web + App · Son 5 dakika"
              accent={C.green}
            />
            <MetricCard
              icon="globe-outline"
              title="Web Canlı"
              value={data?.liveWebUsers ?? 0}
              note="Aktif web ziyaretçisi"
              accent={C.blue}
            />
            <MetricCard
              icon="phone-portrait-outline"
              title="App Canlı"
              value={data?.liveAppUsers ?? 0}
              note="Aktif B2B mobil uygulaması"
              accent={C.green}
            />
            <MetricCard
              icon="receipt-outline"
              title="Bugünkü Sipariş"
              value={data?.approvedTodayOrderCount ?? data?.orderCount ?? 0}
              note="Canlı sipariş akışı"
              accent={C.green}
              onPress={onOrders}
            />
            <MetricCard
              icon="chatbubbles-outline"
              title="Bekleyen Destek"
              value={data?.openSupport ?? 0}
              note="Yanıt bekleyen talepler"
              accent={C.red}
              onPress={onSupport}
            />
            <MetricCard
              icon="alert-circle-outline"
              title="Düşük Stok"
              value={data?.lowStock ?? 0}
              note="Stok kontrolü gerekli"
              accent={C.orange}
              onPress={() => onModule("stok-durumu")}
            />
            <MetricCard
              icon="wallet-outline"
              title="Günlük Ciro"
              value={money(data?.todayRevenue ?? 0)}
              note="Bugünkü sipariş toplamı"
              accent={C.green}
            />
          </View>

          <View style={s.sectionWrap}><SectionTitle title="Hızlı İşlemler" /></View>
          <View style={s.quickGrid}>
            <QuickCard title="Siparişler" subtitle="Siparişleri yönet" icon="receipt-outline" onPress={onOrders} />
            <QuickCard title="Destek" subtitle="Talep ve mesajlar" icon="headset-outline" onPress={onSupport} />
            <QuickCard title="Ürünler" subtitle="Ürün ve stok" icon="cube-outline" onPress={onProducts} />
            <QuickCard title="Müşteriler" subtitle="Müşterileri yönet" icon="people-outline" onPress={onCustomers} />
          </View>

          <View style={s.sectionWrap}><SectionTitle title="Son Onaylanan Siparişler" action="Tümünü Gör" onAction={onOrders} /></View>
          <View style={s.ordersPanel}>
            {approvedOrders.length === 0 ? (
              <EmptyState title="Onaylanan sipariş yok" text="Henüz onaylanmış bir sipariş bulunmuyor." />
            ) : (
              approvedOrders.map((order) => {
                const meta = statusMeta(order.status);
                return (
                  <TouchableOpacity key={String(order.id)} style={s.orderRow} onPress={()=>onOpenOrder(String(order.id))}>
                    <View style={s.orderThumb}>
                      {orderImageUri(order.items?.[0]?.image)?<Image source={{uri:orderImageUri(order.items?.[0]?.image)!}} style={s.orderImage} resizeMode="contain"/>:<Ionicons name="receipt-outline" color={C.blue} size={20} />}
                    </View>
                    <View style={s.orderMain}>
                      <Text style={s.orderNo}>{order.order_number || `#${order.id}`}</Text>
                      <Text style={s.orderCustomer}>{order.billing_details?.companyName || order.customer_name || order.customer_email || "Müşteri"}</Text>
                      <Text style={s.orderDate}>
                        {order.created_at && !Number.isNaN(Date.parse(order.created_at))
                          ? new Date(order.created_at).toLocaleDateString("tr-TR", {
                              timeZone: "Europe/Istanbul",
                              day: "2-digit", month: "2-digit", year: "numeric",
                            })
                          : "Tarih bilgisi yok"}
                      </Text>
                    </View>
                    <View style={s.orderSide}>
                      <Badge label={meta.label} fg={meta.fg} bg={meta.bg} />
                      <Text style={s.orderAmount}>{money(order.total_amount)}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function MetricCard({
  icon,
  title,
  value,
  note,
  accent,
  onPress,
}: {
  icon: IconName;
  title: string;
  value: string | number;
  note: string;
  accent: string;
  onPress?: () => void;
}) {
  return (
    <TouchableOpacity style={s.metric} activeOpacity={onPress ? 0.75 : 1} onPress={onPress}>
      <View style={s.metricTop}>
        <View style={[s.metricIcon, { borderColor: accent + "55" }]}><Ionicons name={icon} size={17} color={accent} /></View>
        <Text style={s.metricTitle}>{title}</Text>
        {onPress ? <Ionicons name="chevron-forward" size={14} color={C.muted} /> : null}
      </View>
      <Text style={s.metricValue}>{value}</Text>
      <Text style={s.metricNote}>{note}</Text>
    </TouchableOpacity>
  );
}

function QuickCard({
  title,
  subtitle,
  icon,
  onPress,
}: {
  title: string;
  subtitle: string;
  icon: IconName;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={s.quick} onPress={onPress} activeOpacity={0.74}>
      <View style={s.quickIcon}><Ionicons name={icon} size={18} color="#9EC4FF" /></View>
      <View style={{flex:1,minWidth:0}}><Text style={s.quickTitle}>{title}</Text>
      <Text style={s.quickSub}>{subtitle}</Text></View>
      <Ionicons name="chevron-forward" size={14} color={C.muted} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page:{flex:1,backgroundColor:C.bg},
  content:{paddingBottom:110,paddingHorizontal:12},
  sectionWrap:{paddingHorizontal:1},
  hero:{paddingVertical:10,paddingHorizontal:4,backgroundColor:C.bg,borderBottomColor:C.lineSoft,borderBottomWidth:1},
  topRow:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8},
  brandBlock:{flex:1,minWidth:0},
  brand:{color:C.text,fontSize:20,fontWeight:"700",letterSpacing:-0.5},
  brandCompact:{fontSize:18},
  brandLight:{color:C.text2,fontWeight:"300"},
  welcome:{color:C.text2,fontSize:12,marginTop:3},
  userPill:{flexShrink:0,padding:4,borderRadius:13,borderWidth:1,borderColor:C.lineSoft,backgroundColor:C.panel,flexDirection:"row",alignItems:"center",gap:5},
  avatar:{width:30,height:30,borderRadius:9,backgroundColor:C.white10,alignItems:"center",justifyContent:"center"},
  avatarText:{color:C.text2,fontWeight:"600"},
  userDetails:{maxWidth:72,paddingRight:2},
  userTitle:{color:C.text,fontSize:11,fontWeight:"600"},
  userSub:{color:C.muted,fontSize:10,marginTop:1},
  heroCopy:{marginTop:8},
  heroTitle:{color:C.text,fontSize:21,lineHeight:26,fontWeight:"800",letterSpacing:-0.4},
  heroTitleCompact:{fontSize:20,lineHeight:25},
  error:{color:C.red,marginVertical:8},
  grid:{marginTop:10,flexDirection:"row",flexWrap:"wrap",gap:8},
  metric:{flexBasis:"46%",flexGrow:1,minWidth:0,padding:10,borderRadius:14,borderWidth:1,borderColor:C.line,backgroundColor:C.panel},
  metricTop:{flexDirection:"row",alignItems:"center",gap:6},
  metricIcon:{width:28,height:28,borderRadius:9,backgroundColor:C.white06,borderWidth:1,alignItems:"center",justifyContent:"center"},
  metricTitle:{flex:1,minWidth:0,color:C.text2,fontSize:12,fontWeight:"600"},
  metricValue:{color:C.text,fontSize:22,fontWeight:"700",marginTop:6},
  metricNote:{color:C.muted,fontSize:11,lineHeight:15,marginTop:3},
  quickGrid:{flexDirection:"row",flexWrap:"wrap",gap:8},
  quick:{flexBasis:"46%",flexGrow:1,minWidth:0,padding:9,borderRadius:13,borderWidth:1,borderColor:C.line,backgroundColor:C.panel,flexDirection:"row",alignItems:"center",gap:6,minHeight:54},
  quickIcon:{width:29,height:29,borderRadius:9,borderWidth:1,borderColor:C.lineSoft,backgroundColor:C.white06,alignItems:"center",justifyContent:"center"},
  quickTitle:{color:C.text,fontSize:12,fontWeight:"600"},
  quickSub:{color:C.muted,fontSize:10,lineHeight:13,marginTop:2},
  ordersPanel:{borderWidth:1,borderColor:C.line,borderRadius:14,backgroundColor:C.panel},
  orderRow:{padding:9,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:C.line,flexDirection:"row",alignItems:"center",gap:8},
  orderThumb:{width:36,height:36,borderRadius:9,backgroundColor:C.panel2,alignItems:"center",justifyContent:"center"},
  orderImage:{width:34,height:34,borderRadius:7,backgroundColor:"#FFFFFF"},
  orderMain:{flex:1,minWidth:0},
  orderNo:{color:C.text,fontSize:12,fontWeight:"700"},
  orderCustomer:{color:C.text2,fontSize:11,marginTop:2},
  orderDate:{color:C.muted,fontSize:10,marginTop:2},
  orderSide:{maxWidth:"40%",flexShrink:1,alignItems:"flex-end",gap:4},
  orderAmount:{color:C.text,fontSize:12,fontWeight:"700",textAlign:"right"},
});
