import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Alert,
  AppState,
  BackHandler,
  Image,
  Linking,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { GlassTabBar } from "./components/GlassTabBar";
import { isBusinessSessionUnreadable, restoreBusinessSession, signOut, type BusinessAuthUser } from "./lib/auth";
import { apiRead, BUSINESS_PRODUCTS_PATH } from "./lib/api";
import { startPendingWidget, stopPendingWidget, refreshPendingWidget } from "./lib/pending-widget";
import { canShowPendingApplications, isPendingApplicationsWidgetUrl } from "./lib/pending-widget-model";
import { resetSupplierDemo } from "./lib/supplier-demo";
import { supplierBackAction } from "./lib/supplier-back";
import { useMobileBranding } from "./lib/branding";
import { getLastBusinessApplicationPress, listenBusinessNotificationPress, registerBusinessPush, unregisterBusinessPush } from "./lib/push";

import { CustomersScreen } from "./screens/CustomersScreen";
import { DashboardScreen } from "./screens/DashboardScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { SupplierApp } from "./screens/supplier/SupplierApp";
import { AiProductScreen } from "./screens/supplier/AiProductScreen";
import { LowStockScreen } from "./screens/LowStockScreen";
import { MarketplaceScreen } from "./screens/MarketplaceScreen";
import { ModuleScreen } from "./screens/ModuleScreen";
import { BusinessApplicationsScreen } from "./screens/BusinessApplicationsScreen";
import { BusinessCustomerCenterScreen } from "./screens/BusinessCustomerCenterScreen";
import { MoreScreen } from "./screens/MoreScreen";
import { OrderDetailScreen } from "./screens/OrderDetailScreen";
import { SupplierOrderDetailScreen } from "./screens/SupplierOrderDetailScreen";
import type { BusinessOrderFilter } from "./lib/business-order-filter";
import { OrdersScreen } from "./screens/OrdersScreen";
import { ProductAddScreen } from "./screens/ProductAddScreen";
import { AiProductStudioScreen } from "./screens/AiProductStudioScreen";
import { ProductsScreen } from "./screens/ProductsScreen";
import { SupportScreen } from "./screens/SupportScreen";
import type { MainTab, Screen } from "./types";
import { C } from "./ui/theme";

function applicationPushScreen(type: string, data: Record<string, unknown>): Screen | null {
  if (type === "supplier_application") return {name:"marketplace",tab:"suppliers"};
  if (type === "order") {
    const orderId = String(data.orderId ?? "");
    return /^[1-9]\d*$/.test(orderId) ? { name: "orderDetail", id: orderId } : { name: "orders" };
  }
  if (type === "support") {
    const ticketId = String(data.ticketId ?? "");
    return /^[1-9]\d*$/.test(ticketId) ? {name:"support",ticketId} : {name:"support"};
  }
  if (type === "order_cancelled") return {name:"support"};
  if (type === "b2b_application") {
    const id = String(data.applicationId ?? "");
    return /^[1-9]\d*$/.test(id) ? {name:"applicationDetail",id} : {name:"applications"};
  }
  return null;
}

export default function App() {
  const branding = useMobileBranding();
  const [screen, setScreen] = useState<Screen>({ name: "login" });
  const [orderFilter,setOrderFilter]=useState<BusinessOrderFilter>("approved");
  const [user, setUser] = useState<BusinessAuthUser | null>(null);
  const [showSplash, setShowSplash] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const [widgetRoute, setWidgetRoute] = useState(false);
  const [pendingApplicationPress, setPendingApplicationPress] = useState<{type:string;data:Record<string,unknown>} | null>(null);

  useEffect(() => {
    let mounted = true;
    const restore = () => restoreBusinessSession()
      .then((session) => {
        if (!mounted || !session) return;
        setUser(session.user);
        setScreen(["b2b_seller", "business_reviewer"].includes(session.user.role) ? { name: "marketplace" } : { name: "dashboard" });
      })
      .catch((error) => console.warn("Business session restoration failed:", error))
      .finally(() => { if (mounted) setSessionReady(true); });
    void restore();
    // iOS can start the app in the background while the phone is locked. Retry on open.
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active" && isBusinessSessionUnreadable()) void restore();
    });
    return () => { mounted = false; listener.remove(); };
  }, []);

  useEffect(() => {
    let mounted = true;
    void getLastBusinessApplicationPress().then(press => {
      if (mounted && press) setPendingApplicationPress(press);
    }).catch(error => console.warn("Business initial notification read failed:",error));
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!user || !pendingApplicationPress) return;
    if (user.role === "super_admin") {
      const target = applicationPushScreen(pendingApplicationPress.type,pendingApplicationPress.data);
      if (target) setScreen(target);
    }
    setPendingApplicationPress(null);
  }, [user,pendingApplicationPress]);

  useEffect(() => {
    // Load the current admin-managed splash at each startup, with an offline deadline.
    const timer = setTimeout(() => setShowSplash(false), branding.loaded ? 1400 : 3500);
    return () => clearTimeout(timer);
  }, [branding.loaded]);

  useEffect(() => {
    // Suppliers must never navigate back to the login screen. Back returns to
    // the supplier overview; at the root it can exit the app, not the session.
    if (user?.role !== "b2b_seller") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      const action = supplierBackAction(screen);
      if (action.kind === "navigate") {
        setScreen(action.screen);
      } else {
        Alert.alert("Uygulamadan çıkılsın mı?",
          "Oturumunuz geri tuşuyla kapatılmaz. Çıkış için Mağazam sekmesindeki Çıkış yap seçeneğini kullanın.", [
            { text: "Vazgeç", style: "cancel" },
            { text: "Uygulamadan Çık", onPress: () => BackHandler.exitApp() },
          ]);
      }
      return true;
    });
    return () => subscription.remove();
  }, [user?.role, screen]);

  useEffect(() => {
    if (!user || user.role === "business_reviewer") return;
    void registerBusinessPush().catch((error) => {
      console.warn("Business push registration failed:", error);
    });
  }, [user]);

  useEffect(() => {
    if (!user || user.role === "business_reviewer") return;
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void registerBusinessPush().catch((error) =>
          console.warn("Business push registration on resume failed:", error),
        );
      }
    });
    return () => listener.remove();
  }, [user?.id, user?.role]);

  useEffect(() => {
    const subscription = listenBusinessNotificationPress((type, data) => {
      const target = applicationPushScreen(type,data);
      if (target) {
        if (user?.role === "super_admin") setScreen(target);
        else if (!user) setPendingApplicationPress({type,data});
        return;
      }
      if (type === "order" && user?.role === "super_admin") {
        const orderId = typeof data.orderId === "string" ? data.orderId : "";
        if (orderId) setScreen({ name: "orderDetail", id: orderId });
        else setScreen({ name: "orders" });
      }
      if (type === "support" && user?.role === "super_admin") setScreen({ name: "support" });
      if (["supplier_order_paid","supplier_paused","supplier_resumed"].includes(type) && user?.role === "b2b_seller")
        setScreen({name:"marketplace",tab:type==="supplier_order_paid"?"orders":"overview"});
    });
    return () => subscription.remove();
  }, [user?.role]);

  useEffect(() => {
    let mounted=true;
    const route=(url:string|null)=>{if(mounted && isPendingApplicationsWidgetUrl(url)) setWidgetRoute(true);};
    void Linking.getInitialURL().then(route).catch(()=>undefined);
    const subscription=Linking.addEventListener("url",event=>route(event.url));
    return ()=>{mounted=false;subscription.remove();};
  },[]);
  useEffect(()=>{
    if(!user || !widgetRoute)return;
    if(canShowPendingApplications(user.role))setScreen({name:"applications"});
    setWidgetRoute(false);
  },[user,widgetRoute]);

  useEffect(()=>{
    if(!sessionReady)return;
    if(!user || !canShowPendingApplications(user.role)){
      // A locked keychain is not a logout: keep the widget and its background tasks.
      if(!user && isBusinessSessionUnreadable())return;
      void stopPendingWidget();
      return;
    }
    void startPendingWidget().catch(()=>undefined);
    const listener=AppState.addEventListener("change",state=>{
      if(state==="active")void refreshPendingWidget().catch(()=>undefined);
    });
    const timer=setInterval(()=>{
      if(AppState.currentState==="active")void refreshPendingWidget().catch(()=>undefined);
    },30000);
    return ()=>{listener.remove();clearInterval(timer);};
  },[sessionReady,user?.id,user?.role]);

  // Warm the lightweight catalog independently of dashboard data and images.
  useEffect(() => {
    if (user && ["admin", "super_admin"].includes(user.role)) {
      void apiRead(BUSINESS_PRODUCTS_PATH).catch(() => undefined);
    }
  }, [user?.id, user?.role]);

  const openProduct = useCallback((id: string) => setScreen({ name: "productEdit", id, backTo: "products" }), []);

  const openModule = (slug: string, origin: "dashboard" | "more" = "dashboard") => {
    if (slug === "stok-durumu") setScreen({ name: "lowStock", backTo: origin });
    else if (slug === "basvurular") setScreen({ name: "applications" });
    else if (slug === "b2b-musteriler") setScreen({ name: "customers" });
    else setScreen({ name: "module", slug });
  };

  const openTab = (tab: MainTab) => {
    if (tab === "dashboard") setScreen({ name: "dashboard" });
    if (tab === "orders") setScreen({ name: "orders" });
    if (tab === "products") setScreen({ name: "products" });
    if (tab === "customers") setScreen({ name: "customers" });
    if (tab === "more") setScreen({ name: "more" });
  };

  return (
    <SafeAreaProvider>
      <View style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />

        {screen.name === "login" ? (
          <LoginScreen
            background={branding.business_mobile_splash}
            onSuccess={(nextUser) => {
              resetSupplierDemo();
              setUser(nextUser);
              setScreen(["b2b_seller", "business_reviewer"].includes(nextUser.role) ? { name: "marketplace" } : { name: "dashboard" });
            }}
          />
        ) : (user?.role === "b2b_seller" || user?.role === "business_reviewer") && screen.name === "aiProductStudio" ? (
          <AiProductScreen
            onBack={() => setScreen({ name: "marketplace", tab: "products" })}
            onCreated={() => setScreen({ name: "marketplace", tab: "products" })}
          />
        ) : user?.role === "b2b_seller" || (user?.role === "business_reviewer" && screen.name === "marketplace") ? (
          <SupplierApp
            demo={user.role === "business_reviewer"}
            onAdminDemo={() => setScreen({ name: "dashboard" })}
            tab={screen.name === "marketplace" ? screen.tab : screen.name === "supplierOrderDetail" ? "orders" : undefined}
            onTab={(tab) => setScreen({ name: "marketplace", tab })}
            onAiProduct={() => setScreen({ name: "aiProductStudio", mode: "supplier" })}
            onLogout={async () => {
              await stopPendingWidget();
              await unregisterBusinessPush();
              await signOut();
              setUser(null);
              setScreen({ name: "login" });
            }}
          />
        ) : screen.name === "marketplace" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <MarketplaceScreen
              isSuper={user?.role === "super_admin" || user?.role === "admin"}
              initialTab={screen.tab}
              onTabChange={(tab) => setScreen({ name: "marketplace", tab })}
              onAiProductAdd={() => setScreen({ name: "aiProductStudio", mode: user?.role === "super_admin" ? "super_admin" : "supplier" })}
              onOpenOrder={(id)=>{if(user?.role==="super_admin"||user?.role==="admin")setScreen({name:"orderDetail",id});}}
              onOpenSupplierOrder={(id)=>{if(user?.role==="b2b_seller")setScreen({name:"supplierOrderDetail",id});}}
              onBack={() => setScreen(user?.role === "b2b_seller" ? { name: "marketplace", tab: "overview" } : { name: "more" })}
              onLogout={async () => {
                await stopPendingWidget();
                await unregisterBusinessPush();
                await signOut();
                setUser(null);
                setScreen({ name: "login" });
              }}
            />
          </SafeAreaView>
        ) : screen.name === "supplierOrderDetail" ? (
          <SafeAreaView style={s.fullSafe} edges={["top","left","right","bottom"]}>
            {user?.role==="b2b_seller" ? (
              <SupplierOrderDetailScreen
                id={screen.id}
                onBack={()=>setScreen({name:"marketplace",tab:"orders"})}
              />
            ) : null}
          </SafeAreaView>
        ) : screen.name === "dashboard" ? (
          <AdminShell reviewer={user?.role === "business_reviewer"} onSupplierDemo={() => setScreen({ name: "marketplace" })} active="dashboard" onTab={openTab}>
            <DashboardScreen
              user={user}
              onOrders={() => setScreen({ name: "orders" })}
              onOpenOrder={(id)=>setScreen({name:"orderDetail",id})}
              onSupport={() => setScreen({ name: "support" })}
              onProducts={() => setScreen({ name: "products" })}
              onCustomers={() => setScreen({ name: "customers" })}
              onModule={(slug) => openModule(slug, "dashboard")}
            />
          </AdminShell>
        ) : screen.name === "orders" ? (
          <AdminShell reviewer={user?.role === "business_reviewer"} onSupplierDemo={() => setScreen({ name: "marketplace" })} active="orders" onTab={openTab}>
            <OrdersScreen
              filter={orderFilter} onFilterChange={setOrderFilter}
              onOpenOrder={(id) => setScreen({ name: "orderDetail", id })}
            />
          </AdminShell>
        ) : screen.name === "orderDetail" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <OrderDetailScreen
              id={screen.id}
              onBack={() => setScreen({ name: "orders" })}
            />
          </SafeAreaView>
        ) : screen.name === "products" ? (
          <AdminShell reviewer={user?.role === "business_reviewer"} onSupplierDemo={() => setScreen({ name: "marketplace" })} active="products" onTab={openTab}>
            <ProductsScreen onAdd={() => setScreen({ name: "productAdd" })}
              onEdit={openProduct}
              onAiAdd={user?.role === "super_admin" ? () => setScreen({ name: "aiProductStudio", mode: "super_admin" }) : undefined} />
          </AdminShell>
        ) : screen.name === "lowStock" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <LowStockScreen
              onBack={() => setScreen(screen.backTo === "more" ? { name: "more" } : { name: "dashboard" })}
              onProducts={() => setScreen({ name: "products" })}
              onEdit={(id) => setScreen({ name: "productEdit", id, backTo: "lowStock", stockBackTo: screen.backTo })}
            />
          </SafeAreaView>
        ) : screen.name === "productEdit" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <ProductAddScreen
              productId={screen.id}
              onBack={() => setScreen(screen.backTo === "products" ? { name: "products" } : { name: "lowStock", backTo: screen.stockBackTo || "dashboard" })}
              onCreated={() => setScreen(screen.backTo === "products" ? { name: "products" } : { name: "lowStock", backTo: screen.stockBackTo || "dashboard" })}
            />
          </SafeAreaView>
        ) : screen.name === "productAdd" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <ProductAddScreen
              onBack={() => setScreen({ name: "products" })}
              onCreated={() => setScreen({ name: "products" })}
            />
          </SafeAreaView>
        ) : screen.name === "aiProductStudio" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <AiProductStudioScreen
              mode={screen.mode}
              onBack={() => setScreen(screen.mode === "supplier" ? { name: "marketplace", tab: "products" } : { name: "products" })}
              onCreated={() => setScreen(screen.mode === "supplier" ? { name: "marketplace", tab: "products" } : { name: "products" })}
            />
          </SafeAreaView>
        ) : screen.name === "customers" ? (
          <AdminShell reviewer={user?.role === "business_reviewer"} onSupplierDemo={() => setScreen({ name: "marketplace" })} active="customers" onTab={openTab}>
            <CustomersScreen
              onOpenCustomer={(id) => setScreen({ name: "customerDetail", id })}
            />
          </AdminShell>
        ) : screen.name === "customerDetail" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <BusinessCustomerCenterScreen
              id={screen.id}
              mode="customer"
              onBack={() => setScreen({ name: "customers" })}
            />
          </SafeAreaView>
        ) : screen.name === "applications" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <BusinessApplicationsScreen
              onBack={() => setScreen({ name: "more" })}
              onOpenApplication={(id) => setScreen({ name: "applicationDetail", id })}
              onOpenCustomer={() => setScreen({ name: "customers" })}
            />
          </SafeAreaView>
        ) : screen.name === "applicationDetail" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <BusinessCustomerCenterScreen
              id={screen.id}
              mode="application"
              onBack={() => setScreen({ name: "applications" })}
              onOpenCustomer={(id) => setScreen({ name: "customerDetail", id })}
            />
          </SafeAreaView>
        ) : screen.name === "support" ? (
          <SafeAreaView style={s.fullSafe} edges={["top","left","right","bottom"]}>
            <SupportScreen initialTicketId={screen.ticketId}
              onExit={()=>setScreen({name:"more"})}
              readOnly={user?.role === "business_reviewer"}
              isSuperAdmin={user?.role === "super_admin"} />
          </SafeAreaView>
        ) : screen.name === "more" ? (
          <AdminShell reviewer={user?.role === "business_reviewer"} onSupplierDemo={() => setScreen({ name: "marketplace" })} active="more" onTab={openTab}>
            <MoreScreen
              user={user}
              onSupport={() => setScreen({ name: "support" })}
              onMarketplace={() => setScreen({ name: "marketplace" })}
              onModule={(slug) => openModule(slug, "more")}
              onLogout={async () => {
                await stopPendingWidget();
                await unregisterBusinessPush();
                await signOut();
                setUser(null);
                setScreen({ name: "login" });
              }}
            />
          </AdminShell>
        ) : screen.name === "module" ? (
          <SafeAreaView style={s.fullSafe} edges={["top", "left", "right", "bottom"]}>
            <ModuleScreen
              slug={screen.slug}
              onBack={() => setScreen({ name: "more" })}
            />
          </SafeAreaView>
        ) : null}

        {showSplash || !sessionReady ? (
          <View style={s.splash} pointerEvents="none">
            {branding.business_mobile_splash || branding.business_mobile_logo ? (
              <Image
                source={{
                  uri:
                    branding.business_mobile_splash ||
                    branding.business_mobile_logo ||
                    "",
                }}
                style={s.splashImage}
                resizeMode="cover"
              />
            ) : (
              <Text style={s.splashText}>Çalışkan Business</Text>
            )}
          </View>
        ) : null}
      </View>
    </SafeAreaProvider>
  );
}

function AdminShell({
  active,
  onTab,
  children,
  reviewer = false,
  onSupplierDemo,
}: {
  active: MainTab;
  onTab: (tab: MainTab) => void;
  children: ReactNode;
  reviewer?: boolean;
  onSupplierDemo?: () => void;
}) {
  return (
    <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
      <View style={s.shell}>
        {reviewer ? (
          <View style={s.reviewNotice}>
            <Text style={s.reviewNoticeText}>
              İnceleme hesabı · Temsilî veriler · Salt okunur
            </Text>
            <Text accessibilityRole="button" onPress={onSupplierDemo} style={s.reviewSwitch}>Tedarikçi görünümüne dön</Text>
          </View>
        ) : null}
        {children}
        <GlassTabBar active={active} onTab={onTab} />
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  safe: { flex: 1, backgroundColor: C.bg },
  fullSafe: { flex: 1, backgroundColor: C.bg },
  shell: { flex: 1, backgroundColor: C.bg },
  reviewNotice: { paddingHorizontal: 16, paddingVertical: 8, backgroundColor: C.panel, borderBottomColor: C.line, borderBottomWidth: 1 },
  reviewSwitch: { fontSize: 14, fontWeight: "700", color: C.text, textAlign: "center", textDecorationLine: "underline", paddingVertical: 12 },
  reviewNoticeText: { fontSize: 11, fontWeight: "600", color: C.text2, textAlign: "center" },
  splash: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  splashImage: {
    width: "100%",
    height: "100%",
  },
  splashText: {
    color: C.text,
    fontSize: 28,
    fontWeight: "600",
  },
});
