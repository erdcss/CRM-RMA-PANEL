import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SupplierTab } from "../../components/SupplierWorkspaceShell";
import { apiFetch } from "../../lib/api";
import { getBusinessSession } from "../../lib/auth";
import { deleteBackgroundItem, readBackgroundItem, writeBackgroundItem } from "../../lib/background-secure-store";
import { supplierTasks, type SupplierProduct, type SupplierProfile, type SupplierStats, type SupplierTask } from "../../lib/supplier-data";
import { isApprovedBusinessOrder } from "../../ui/theme";
import type { SupplierOrder } from "../SupplierOrderDetailScreen";
import { HomeTab } from "./HomeTab";
import { ChatSheet, MessagesTab, type Chat } from "./MessagesTab";
import { OrderSheet, OrdersTab } from "./OrdersTab";
import { AddProductSheet, ProductSheet, ProductsTab, type ProductFilter } from "./ProductsTab";
import { DesignSheet, ReelsSheet, StatusSheet, StoreTab, type StorePage } from "./StoreTab";
import { Btn, Notice, P, TopAction, TopBar, errorText, u, type IconName } from "./ui";

type Tab = "overview" | "orders" | "products" | "messages" | "settings";
const TABS: Array<{ key: Tab; label: string; icon: IconName; on: IconName }> = [
  { key: "overview", label: "Bugün", icon: "home-outline", on: "home" },
  { key: "orders", label: "Siparişler", icon: "receipt-outline", on: "receipt" },
  { key: "products", label: "Ürünler", icon: "cube-outline", on: "cube" },
  { key: "messages", label: "Mesajlar", icon: "chatbubble-outline", on: "chatbubble" },
  { key: "settings", label: "Mağazam", icon: "storefront-outline", on: "storefront" },
];
const asTab = (tab?: string): Tab => TABS.find(t => t.key === tab)?.key || (tab === "stores" || tab === "reels" ? "settings" : "overview");
type Open = { kind: "order"; order: SupplierOrder } | { kind: "add" } | { kind: "product"; product: SupplierProduct | null }
  | { kind: "chat"; chat: Chat } | { kind: "store"; page: StorePage } | null;

// iOS drops a modal that is presented while the previous one is still closing.
const MODAL_GAP = 450;

/** The whole supplier side of the app. Administrators never render this component. */
export function SupplierApp({ tab: wanted, demo, onAdminDemo, onTab, onAiProduct, onLogout }: {
  tab?: string; demo?: boolean; onAdminDemo?: () => void; onTab: (tab: SupplierTab) => void; onAiProduct: () => void; onLogout: () => void | Promise<void>;
}) {
  const tab = asTab(wanted);
  const insets = useSafeAreaInsets();
  const [profile, setProfile] = useState<SupplierProfile | null>(null);
  const [stats, setStats] = useState<SupplierStats | null>(null);
  const [orders, setOrders] = useState<SupplierOrder[] | null>(null);
  const [products, setProducts] = useState<SupplierProduct[] | null>(null);
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [blocked, setBlocked] = useState<string[]>([]);
  const blockKey = useRef<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState("");
  const [filter, setFilter] = useState<ProductFilter>("all");
  const [open, setOpen] = useState<Open>(null);
  const scroll = useRef<ScrollView>(null);

  // Every answer fills its own part of the screen; one slow request never hides the rest.
  const load = useCallback(async () => {
    const errors: string[] = []; let why = "";
    const get = async <T,>(path: string, apply: (v: T) => void, label: string) => {
      try { apply(await apiFetch<T>(path)); } catch (e) { errors.push(label); why = errorText(e, ""); }
    };
    await Promise.all([
      get<SupplierProfile | null>("/api/marketplace/me", setProfile, "mağaza"),
      get<SupplierStats>("/api/marketplace/seller/dashboard", setStats, "özet"),
      get<SupplierOrder[]>("/api/marketplace/seller/orders", v => setOrders(v.filter(o => isApprovedBusinessOrder(o.status))), "siparişler"),
      get<SupplierProduct[]>("/api/marketplace/seller/products", setProducts, "ürünler"),
      get<Chat[]>("/api/marketplace/conversations", setChats, "mesajlar"),
    ]);
    setFailed(errors); setReason(why);
  }, []);
  useEffect(() => {
    void load();
    const listener = AppState.addEventListener("change", state => { if (state === "active") void load(); });
    return () => listener.remove();
  }, [load]);
  useEffect(() => {
    if (Platform.OS === "web") return;
    void (async () => {
      const session = await getBusinessSession();
      if (!session) return;
      blockKey.current = "supplier-blocked-buyers." + session.user.id;
      const saved = JSON.parse(await readBackgroundItem(blockKey.current) || "[]");
      if (Array.isArray(saved)) setBlocked(saved.map(String));
    })().catch(() => undefined);
  }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [tab]);

  const tasks = useMemo(() => supplierTasks({ profile, products, stats }), [profile, products, stats]);
  const visibleChats = useMemo(() => chats?.filter(c => !blocked.includes(String(c.buyer_user_id))) || null, [chats, blocked]);
  const verified = !!profile?.admin_verified;
  const go = (next: Tab) => { if (next === "products") setFilter("all"); onTab(next); };
  const done = (message: string) => { setOpen(null); setToast(message); void load(); };
  const runTask = (task: SupplierTask) => {
    if (task.target === "settings") setOpen({ kind: "store", page: "status" });
    else if (task.target === "stores") setOpen({ kind: "store", page: "design" });
    else if (task.target === "products:new") setOpen({ kind: "add" });
    else { setFilter(task.target.split(":")[1] as ProductFilter); onTab("products"); }
  };
  async function saveBlocked(next: string[]) {
    if (blockKey.current) await (next.length ? writeBackgroundItem(blockKey.current, JSON.stringify(next)) : deleteBackgroundItem(blockKey.current));
    setBlocked(next);
  }
  const add = <TopAction icon="add" label="Ürün ekle" onPress={() => setOpen({ kind: "add" })} />;
  const company = profile?.company_name || "Çalışkan Business";
  return <View style={[a.root, { paddingTop: insets.top }]}>
    <StatusBar barStyle="light-content" backgroundColor={P.ink} />
    <TopBar title={tab === "overview" ? company : TABS.find(t => t.key === tab)!.label}
      subtitle={demo ? "Demo hesap, örnek veriler" : undefined}
      right={tab === "overview" || tab === "products" ? add : undefined} />
    <ScrollView ref={scroll} style={a.page} contentContainerStyle={a.grow} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={tab === "overview" ? P.onInk : P.ink}
        onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}>
      {tab === "overview" ? <View style={a.bounce} /> : null}
      {failed.length ? <View style={[a.problem, tab === "overview" && { backgroundColor: P.ink }]}>
        <Notice tone="bad">{"Yüklenemedi: " + failed.join(", ") + ". " + reason}</Notice>
        <Btn title="Yeniden dene" kind="plain" onPress={() => void load()} /></View> : null}
      {tab === "overview" ? <HomeTab orders={orders} tasks={tasks} ready={!!products && !!profile} onTask={runTask}
        onOrder={order => setOpen({ kind: "order", order })} onOrders={() => go("orders")} /> : null}
      {tab === "orders" ? <OrdersTab orders={orders} onOrder={order => setOpen({ kind: "order", order })} /> : null}
      {tab === "products" ? <ProductsTab products={products} filter={filter} onFilter={setFilter}
        onOpen={product => setOpen({ kind: "product", product })} onAdd={() => setOpen({ kind: "add" })} /> : null}
      {tab === "messages" ? <MessagesTab chats={visibleChats} onOpen={chat => setOpen({ kind: "chat", chat })} /> : null}
      {tab === "settings" ? <StoreTab profile={profile} stats={stats} blocked={blocked.length} onAdminDemo={demo ? onAdminDemo : undefined} onPage={page => setOpen({ kind: "store", page })}
        onUnblock={() => void saveBlocked([]).catch(() => setToast("Engeller kaldırılamadı."))} onLogout={onLogout} /> : null}
    </ScrollView>
    {toast ? <View style={a.toast} pointerEvents="none" accessibilityLiveRegion="polite"><Text style={a.toastText}>{toast}</Text></View> : null}
    <View style={[a.nav, { paddingBottom: insets.bottom }]}><View style={a.navRow} accessibilityRole="tablist">
      {TABS.map(t => {
        const on = t.key === tab;
        return <TouchableOpacity key={t.key} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t.label} onPress={() => go(t.key)} style={a.navItem}>
          <View style={[a.navIcon, on && a.navIconOn]}><Ionicons name={on ? t.on : t.icon} size={21} color={on ? P.ink : P.soft} /></View>
          <Text style={[a.navText, on && a.navTextOn]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{t.label}</Text>
        </TouchableOpacity>;
      })}
    </View></View>

    {open?.kind === "order" ? <OrderSheet order={open.order} onClose={() => setOpen(null)} /> : null}
    {open?.kind === "add" ? <AddProductSheet onClose={() => setOpen(null)} onAi={() => { setOpen(null); onAiProduct(); }}
      onManual={() => { setOpen(null); setTimeout(() => setOpen({ kind: "product", product: null }), MODAL_GAP); }} /> : null}
    {open?.kind === "product" ? <ProductSheet product={open.product} verified={verified} onClose={() => setOpen(null)} onSaved={done} /> : null}
    {open?.kind === "chat" ? <ChatSheet chat={open.chat} onClose={() => { setOpen(null); void load(); }} onClosedChat={done}
      onBlock={buyer => saveBlocked([...new Set([...blocked, buyer])])} /> : null}
    {open?.kind === "store" && open.page === "design" ? <DesignSheet company={profile?.company_name || ""} verified={verified} onClose={() => setOpen(null)} onSaved={done} /> : null}
    {open?.kind === "store" && open.page === "reels" ? <ReelsSheet reels={stats?.reels || []} onClose={() => setOpen(null)} onChanged={load} /> : null}
    {open?.kind === "store" && open.page === "status" && profile ? <StatusSheet profile={profile} onClose={() => setOpen(null)} onChanged={load} /> : null}
  </View>;
}
const a = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.ink }, page: { flex: 1, backgroundColor: P.bg }, grow: { flexGrow: 1 },
  // Keeps the ink header colour behind the pull-to-refresh spinner.
  bounce: { position: "absolute", top: -600, left: 0, right: 0, height: 600, backgroundColor: P.ink },
  problem: { padding: 16, paddingBottom: 8, gap: 8 },
  toast: { backgroundColor: P.good, paddingHorizontal: 16, paddingVertical: 12 }, toastText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700", textAlign: "center" },
  nav: { backgroundColor: P.card, borderTopWidth: 1, borderTopColor: P.line }, navRow: { flexDirection: "row", paddingTop: 7, paddingBottom: 5, paddingHorizontal: 4 },
  navItem: { flex: 1, minWidth: 0, minHeight: 50, alignItems: "center", gap: 3 }, navIcon: { width: 50, height: 29, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  navIconOn: { backgroundColor: P.yellow }, navText: { color: P.soft, fontSize: 12, fontWeight: "600" }, navTextOn: { color: P.ink, fontWeight: "800" },
});
