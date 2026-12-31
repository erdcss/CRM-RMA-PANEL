import { Switch, Route, useLocation } from "wouter";
import {useDukkanTextScaleRuntime} from "@/lib/dukkan-text-scale";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { RefreshCw } from "lucide-react";
import { NotificationCenter } from "@/components/notification-center";
import B2BStorefront from "@/pages/b2b-storefront";
import { lazy, Suspense, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBranding } from "@/hooks/use-branding";
import { sizedBrandImage } from "@/lib/brand-image";
import { trackSession } from "@/lib/analytics";
import { B2BMetaPixelConsent } from "@/components/meta-pixel-consent";
import { B2BBottomNav } from "@/components/b2b-bottom-nav";
import { B2BMobilePullToRefresh } from "@/components/b2b-mobile-pull-to-refresh";
import { B2BMobileDownloadHeader } from "@/components/b2b-footer";

// Keep the storefront entry lightweight; load the other routes only when selected.
const Dashboard = lazy(() => import("@/pages/dashboard"));
const Kayitlar = lazy(() => import("@/pages/kayitlar"));
const Istatistikler = lazy(() => import("@/pages/istatistikler"));
const Musteriler = lazy(() => import("@/pages/musteriler"));
const Ayarlar = lazy(() => import("@/pages/ayarlar"));
const AdminMeta = lazy(() => import("@/pages/admin-meta"));
const AdminTimedCampaigns = lazy(() => import("@/pages/admin-timed-campaigns"));
const AdminSupport = lazy(() => import("@/pages/admin-support"));
const Depolar = lazy(() => import("@/pages/depolar"));
const Tedarikciler = lazy(() => import("@/pages/tedarikciler"));
const Faturalar = lazy(() => import("@/pages/faturalar"));
const KayitDetay = lazy(() => import("@/pages/kayit-detay"));
const NotFound = lazy(() => import("@/pages/not-found"));
const Login = lazy(() => import("@/pages/login"));
const Yoneticiler = lazy(() => import("@/pages/yoneticiler"));
const YapayZeka = lazy(() => import("@/pages/yapay-zeka"));
const AdminProductAdd = lazy(() => import("@/pages/admin-product-add"));
const AdminProducts = lazy(() => import("@/pages/admin-products"));
const AdminProductAiImport = lazy(() => import("@/pages/admin-product-ai-import"));
const AdminProductEdit = lazy(() => import("@/pages/admin-product-edit"));
const AdminReturns = lazy(() => import("@/pages/admin-returns"));
const AdminStock = lazy(() => import("@/pages/admin-stock"));
const AdminOrders = lazy(() => import("@/pages/admin-orders"));
const AdminOrderDetail = lazy(() => import("@/pages/admin-order-detail"));
const AdminApplications = lazy(() => import("@/pages/admin-applications"));
const AdminB2BCustomers = lazy(() => import("@/pages/admin-b2b-customers"));
const AdminWhatsAppCampaigns = lazy(() => import("@/pages/admin-whatsapp-campaigns"));
const AdminB2BCustomerDetail = lazy(() => import("@/pages/admin-b2b-customer-detail"));
const AdminHomepage = lazy(() => import("@/pages/admin-homepage"));
const AdminCategoryEdit = lazy(() => import("@/pages/admin-category-edit"));
const AdminPaymentSettingsPage = lazy(() => import("@/pages/admin-payment-settings"));
const AdminReels = lazy(() => import("@/pages/admin-reels"));
const AdminNotifications = lazy(() => import("@/pages/admin-notifications"));
const Dukkan = lazy(() => import("@/pages/dukkan"));
const DukkanProductEdit = lazy(() => import("@/pages/dukkan-product-edit"));
const DukkanCariEdit = lazy(() => import("@/pages/dukkan-cari-edit"));
const DukkanSalesInvoiceEdit = lazy(() => import("@/pages/dukkan-sales-invoice-edit"));
const DukkanLogin = lazy(() => import("@/pages/dukkan-login"));
const B2BRoundCampaign = lazy(() => import("@/pages/b2b-round-campaign"));
const loadB2BProductPage = () => import("@/pages/b2b-product");
const B2BProductPage = lazy(loadB2BProductPage);
const B2BLogin = lazy(() => import("@/pages/b2b-login"));
const B2BRegister = lazy(() => import("@/pages/b2b-register"));
const B2BAccount = lazy(() => import("@/pages/b2b-account"));
const B2BOrders = lazy(() => import("@/pages/b2b-orders"));
const B2BPaymentPage = lazy(() => import("@/pages/b2b-payment"));
const B2BSupport = lazy(() => import("@/pages/b2b-support"));
const B2BPrivacyPage = lazy(() => import("@/pages/b2b-privacy"));
const B2BTermsPage = lazy(() => import("@/pages/b2b-terms"));
const B2BInfoPage = lazy(() => import("@/pages/b2b-info"));
const B2BAboutPage = lazy(() => import("@/pages/b2b-about"));
const AdminMarketplace = lazy(() => import("@/pages/admin-marketplace"));
const MarketplaceSeller = lazy(() => import("@/pages/marketplace-seller"));
const MarketplaceSellerProduct = lazy(() => import("@/pages/marketplace-seller-product"));
const loadB2BCategoryPages = () => import("@/pages/b2b-categories");
const B2BCategoryPage = lazy(loadB2BCategoryPages);
const B2BCategoriesDirectory = lazy(() => loadB2BCategoryPages().then(m => ({ default: m.B2BCategoriesDirectory })));
const B2BDistanceSalesPage = lazy(() => import("@/pages/b2b-commerce-legal").then(m => ({ default: m.B2BDistanceSalesPage })));
const B2BDeliveryReturnsPage = lazy(() => import("@/pages/b2b-commerce-legal").then(m => ({ default: m.B2BDeliveryReturnsPage })));
const MarketplaceDirectory = lazy(() => import("@/pages/marketplace-public").then(m => ({ default: m.MarketplaceDirectory })));
const MarketplaceShop = lazy(() => import("@/pages/marketplace-public").then(m => ({ default: m.MarketplaceShop })));
const MarketplaceBuyerInbox = lazy(() => import("@/pages/marketplace-public").then(m => ({ default: m.MarketplaceBuyerInbox })));
const MarketplaceProduct = lazy(() => import("@/pages/marketplace-public").then(m => ({ default: m.MarketplaceProduct })));
const MarketplaceReels = lazy(() => import("@/pages/marketplace-public").then(m => ({ default: m.MarketplaceReels })));

function RouteLoading() {
  return <div role="status" className="flex min-h-[40vh] items-center justify-center p-6 text-sm text-slate-500">Yükleniyor…</div>;
}

function isMarketplaceHost() {
  const configuredMode = String((import.meta as any).env?.VITE_APP_MODE || "").toLowerCase();
  if (configuredMode === "marketplace") return true;
  if (configuredMode === "admin" || configuredMode === "b2b") return false;
  if (typeof window === "undefined") return false;
  const hostname = window.location.hostname.toLowerCase();
  return hostname === "pazaryeri.ecalisgan.com" ||
    hostname.startsWith("pazaryeri-") && hostname.endsWith(".up.railway.app");
}

function isB2BHost() {
  const configuredMode = String((import.meta as any).env?.VITE_APP_MODE || "").toLowerCase();
  if (configuredMode === "b2b") return true;
  if (configuredMode === "admin") return false;
  if (typeof window === "undefined") return false;

  const hostname = window.location.hostname.toLowerCase();
  return (
    hostname === "b2b.ecalisgan.com" ||
    hostname.startsWith("caliskan-b2b-web-") ||
    hostname.includes("caliskan-b2b-web")
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/pazaryeri" component={AdminMarketplace} />
      <Route path="/dukkan/urunler/yeni" component={Dukkan} />
      <Route path="/dukkan/urunler/:id">{(params)=><DukkanProductEdit id={params.id}/>}</Route>
      <Route path="/dukkan/cariler/:id">{(params)=><DukkanCariEdit id={params.id}/>}</Route>
      <Route path="/dukkan/faturalar/:id">{(params)=><DukkanSalesInvoiceEdit id={params.id}/>}</Route>
      <Route path="/dukkan" component={Dukkan} />
      <Route path="/kayitlar" component={Kayitlar} />
      <Route path="/kayit/:id" component={KayitDetay} />
      <Route path="/istatistikler" component={Istatistikler} />
      <Route path="/musteriler" component={Musteriler} />
      <Route path="/depolar" component={Depolar} />
      <Route path="/tedarikciler" component={Tedarikciler} />
      <Route path="/faturalar" component={Faturalar} />
      <Route path="/ayarlar" component={Ayarlar} />
      <Route path="/meta" component={AdminMeta} />
      <Route path="/kampanyalar/sureli" component={AdminTimedCampaigns} />
      <Route path="/destek" component={AdminSupport} />
      <Route path="/yoneticiler" component={Yoneticiler} />
      <Route path="/yapay-zeka" component={YapayZeka} />
      <Route path="/urunler" component={AdminProducts} />
      <Route path="/urunler/ekle" component={AdminProductAdd} />
      <Route path="/urunler/ai-aktar" component={AdminProductAiImport} />
      <Route path="/urunler/:id" component={AdminProductEdit} />
      <Route path="/urun-ekle" component={AdminProductAdd} />
      <Route path="/iade-islemleri" component={AdminReturns} />
      <Route path="/stok-durumu" component={AdminStock} />
      <Route path="/siparisler/:id" component={AdminOrderDetail} />
      <Route path="/siparisler" component={AdminOrders} />
      <Route path="/basvurular/:id">{(params) => <AdminB2BCustomerDetail id={params.id} source="application" />}</Route>
      <Route path="/basvurular" component={AdminApplications} />
      <Route path="/b2b-musteriler/:id">{(params) => <AdminB2BCustomerDetail id={params.id} source="customer" />}</Route>
      <Route path="/b2b-musteriler" component={AdminB2BCustomers} />
      <Route path="/whatsapp-kampanyalar" component={AdminWhatsAppCampaigns} />
      <Route path="/ana-sayfa/kategori/:category" component={AdminCategoryEdit} />
      <Route path="/ana-sayfa" component={AdminHomepage} />
      <Route path="/odeme-ekrani" component={AdminPaymentSettingsPage} />
      <Route path="/reelsler" component={AdminReels} />
      <Route path="/bildirimler" component={AdminNotifications} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AppContent() {
  // The restricted store-manager branch needs to react to SPA route changes.
  const [appPath] = useLocation();
  const dukkanPath=appPath.split("?")[0];
  useDukkanTextScaleRuntime(dukkanPath==="/dukkan"||dukkanPath.startsWith("/dukkan/"));
  const { data: user, isLoading } = useQuery<{ id: number; username: string; role: string; appAccess: string; isActive: boolean } | null>({
    queryKey: ["/api/auth/me"],
    retry: false,
  });

  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/service-worker.js").catch((error) => {
        console.error("Service Worker registration failed:", error);
      });
    }
  }, []);

  return (
    <>
      {isLoading ? null : user && dukkanPath.startsWith("/dukkan") && !["super_admin", "admin"].includes(user.role) ? (
          /^\/dukkan\/urunler\/\d+$/.test(dukkanPath)
            ? <DukkanProductEdit id={dukkanPath.split("/").pop()||""}/>
            : /^\/dukkan\/faturalar\/(?:archive-)?\d+$/.test(dukkanPath)
              ? <DukkanSalesInvoiceEdit id={dukkanPath.split("/").pop()||""}/>
              : <Dukkan />
        ) : user && ["super_admin", "admin"].includes(user.role) ? (
          <SidebarProvider defaultOpen={typeof document === "undefined" || !document.cookie.split(";").some(item => item.trim() === "sidebar_state=false")} style={style as React.CSSProperties}>
            <div className="flex h-dvh max-h-dvh w-full overflow-hidden">
              <AppSidebar username={user.username} role={user.role} />
              <div className="flex flex-col flex-1 min-w-0 min-h-0">
                <header className="flex items-center justify-between p-4 border-b shrink-0 pt-[max(1rem,env(safe-area-inset-top))]">
                  <SidebarTrigger className="shrink-0" aria-label="Sol menüyü aç veya kapat" data-testid="button-sidebar-toggle" />
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label="Programı yenile" title="Programı yenile" data-testid="button-program-refresh"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border bg-background text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={()=>{if(window.confirm("Program yenilensin mi? Kaydedilmemiş değişiklikler kaybolabilir."))window.location.reload();}}>
                      <RefreshCw className="h-4 w-4" aria-hidden="true"/>
                    </button>
                    <NotificationCenter />
                    <ThemeToggle />
                  </div>
                </header>
                <div className="flex-1 min-h-0 overflow-hidden">
                  <Router />
                </div>
              </div>
            </div>
          </SidebarProvider>
        ) : (
          typeof window !== "undefined" && window.location.pathname.startsWith("/dukkan") ? <DukkanLogin /> : <Login />
        )}
      <Toaster />
    </>
  );
}

function MarketplaceDomainRedirect() {
  const destination = typeof window === "undefined"
    ? "https://pazaryeri.ecalisgan.com/"
    : "https://pazaryeri.ecalisgan.com" +
      (window.location.pathname === "/satici" || window.location.pathname === "/satici/" ? "/" : window.location.pathname) +
      window.location.search;
  useEffect(() => {
    window.location.replace(destination);
  }, [destination]);
  return <main className="flex min-h-screen items-center justify-center bg-[#f8f8f6] px-4 text-center text-slate-900">
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Pazaryeri yeni adrese taşındı</h1>
      <p className="text-sm text-slate-600">Pazaryeri işlemleri artık ayrı platform üzerinden yapılıyor.</p>
      <a href={destination} className="inline-block rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white">Pazaryerine git</a>
    </div>
  </main>;
}

function B2BWebsite() {
  const [routePath] = useLocation();
  const isPaymentPage = routePath === "/odeme" || routePath.startsWith("/odeme/");
  const isRegistrationPage = routePath === "/kayit-ol" || routePath.startsWith("/kayit-ol/");
  const hideBottomNav = isPaymentPage || isRegistrationPage;
  const reduceMotion = useReducedMotion();
  // Category pages switch in place: no fade-out, no rebuilt header, footer and product list.
  const transitionKey = /^\/kategori(?:ler)?(?:\/|$)/.test(routePath) ? "categories" : routePath;
  // Fetch the most used pages while idle so the first tap does not wait for their code.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadB2BCategoryPages().catch(() => undefined);
      void loadB2BProductPage().catch(() => undefined);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>(".b2b-site");
    if (scroller) scroller.scrollTop = 0;
    if (routePath !== "/hakkimizda" && document.title === "Hakkımızda · Çalışkan B2B | İşletmelere toptan tedarik") document.title = "Çalışkan B2B";
  }, [routePath]);
  useEffect(() => {
    document.title = routePath === "/hakkimizda" ? "Hakkımızda · Çalışkan B2B | İşletmelere toptan tedarik" : "Çalışkan B2B";
    void trackSession();
    const timer = window.setInterval(() => {
      void trackSession();
    }, 60_000);
    // Returning to the tab restores page presence without waiting a minute.
    const onVisibility=()=>{if(!document.hidden)void trackSession();};
    document.addEventListener("visibilitychange",onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange",onVisibility);
    };
  }, []);
  // SPA route changes must update the current page, not count the same
  // browser tab as one simultaneous visitor on every previously opened page.
  useEffect(()=>{
    void trackSession();
  },[routePath]);

  return (
    <div className={`b2b-site h-dvh min-h-0 overflow-x-hidden overflow-y-auto overscroll-y-contain pb-[var(--b2b-nav-space)] ${hideBottomNav ? "[--b2b-nav-space:0px]" : "[--b2b-nav-space:calc(106px+env(safe-area-inset-bottom,0px))] md:[--b2b-nav-space:116px]"}`}>
      <B2BMetaPixelConsent />
      <B2BMobileDownloadHeader />
      <B2BMobilePullToRefresh />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={transitionKey}
          initial={reduceMotion ? false : { opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0, transitionEnd: { transform: "none" } }}
          exit={reduceMotion ? undefined : { opacity: 0, x: -10 }}
          transition={{ duration: reduceMotion ? 0 : 0.12, ease: "easeOut" }}
        >
      <Suspense fallback={<RouteLoading />}>
      <Switch location={routePath}>
        <Route path="/" component={B2BStorefront} />
        <Route path="/kategoriler" component={B2BCategoriesDirectory} />
        {/* Keep the nested route before the parent category route. */}
        <Route path="/kategori/:category/alt/:subcategory">{(params)=><B2BCategoryPage category={params.category} subcategoryId={params.subcategory}/>}</Route>
        <Route path="/kategori/:category">{(params)=><B2BCategoryPage category={params.category}/>}</Route>
        <Route path="/urun/:id" component={B2BProductPage} />
        <Route path="/magazalar" component={MarketplaceDirectory} />
        <Route path="/reels" component={MarketplaceReels} />
        <Route path="/magaza/:slug/urun/:productId">{(params) => <MarketplaceProduct slug={params.slug} productId={params.productId} />}</Route>
        <Route path="/magaza/:slug">{(params) => <MarketplaceShop slug={params.slug} />}</Route>
        <Route path="/satici/urun/:id" component={MarketplaceDomainRedirect} />
        <Route path="/satici" component={MarketplaceDomainRedirect} />
        <Route path="/mesajlarim" component={MarketplaceBuyerInbox} />
        <Route path="/pazaryeri-sepetim" component={B2BOrders} />
        <Route path="/uye-girisi" component={B2BLogin} />
        <Route path="/login" component={B2BLogin} />
        <Route path="/kayit-ol" component={B2BRegister} />
        <Route path="/hesabim" component={B2BAccount} />
        <Route path="/siparislerim" component={B2BOrders} />
        <Route path="/odeme" component={B2BPaymentPage} />
        <Route path="/destek" component={B2BSupport} />
        <Route path="/hakkimizda" component={B2BAboutPage} />
        <Route path="/iletisim" component={B2BInfoPage} />
        <Route path="/kampanyalar" component={B2BRoundCampaign} />
        <Route path="/akademi" component={B2BInfoPage} />
        <Route path="/support" component={B2BSupport} />
        <Route path="/privacy" component={B2BPrivacyPage} />
        <Route path="/gizlilik-politikasi" component={B2BPrivacyPage} />
        <Route path="/kullanim-kosullari" component={B2BTermsPage} />
        <Route path="/mesafeli-satis-sozlesmesi" component={B2BDistanceSalesPage} />
        <Route path="/teslimat-iade" component={B2BDeliveryReturnsPage} />
        <Route component={B2BStorefront} />
      </Switch>
      </Suspense>
        </motion.div>
      </AnimatePresence>
      {!hideBottomNav && <B2BBottomNav />}
    </div>
  );
}

function MarketplaceWebsite() {
  useEffect(() => {
    document.title = "Çalışkan B2B | Tedarikçi Paneli";
  }, []);
  return (
    <div className="b2b-site h-dvh min-h-0 overflow-x-hidden overflow-y-auto overscroll-y-contain">
      <Switch>
        <Route path="/" component={MarketplaceSeller} />
        <Route path="/satici" component={MarketplaceSeller} />
        <Route path="/auth/login" component={MarketplaceSeller} />
        <Route path="/auth/register" component={MarketplaceSeller} />
        <Route path="/satici/urun/:id">{(params) => <MarketplaceSellerProduct id={params.id} />}</Route>
        <Route path="/urun/:id" component={B2BProductPage} />
        <Route path="/magazalar" component={MarketplaceDirectory} />
        <Route path="/magaza/:slug/urun/:productId">{(params) => <MarketplaceProduct slug={params.slug} productId={params.productId} />}</Route>
        <Route path="/magaza/:slug">{(params) => <MarketplaceShop slug={params.slug} />}</Route>
        <Route path="/reels" component={MarketplaceReels} />
        <Route path="/mesajlarim" component={MarketplaceBuyerInbox} />
        <Route path="/pazaryeri-sepetim" component={B2BOrders} />
        <Route path="/uye-girisi" component={B2BLogin} />
        <Route path="/login" component={B2BLogin} />
        <Route path="/kayit-ol" component={B2BRegister} />
        <Route component={MarketplaceSeller} />
      </Switch>
    </div>
  );
}

function BrandingRuntime() {
  const { data: branding } = useBranding();

  useEffect(() => {
    const marketplace = isMarketplaceHost();
    const isB2B = isB2BHost() || marketplace;
    const isDukkan = typeof window !== "undefined" && window.location.pathname.startsWith("/dukkan");
    const appName = isDukkan ? "Çalışkan Dükkan" : marketplace ? "Çalışkan B2B | Tedarikçi Paneli" : isB2B ? "Çalışkan B2B" : "Çalışkan Core";
    const iconEndpoint = `/api/public/branding-icon/${isB2B ? "b2b" : "admin"}?v=6`;
    const uploadedFavicon = isDukkan ? branding?.dukkan_logo : isB2B ? branding?.b2b_favicon : branding?.admin_favicon;

    document.title = appName;

    const applicationName = document.querySelector<HTMLMetaElement>('meta[name="application-name"]');
    if (applicationName) applicationName.content = appName;

    const appleTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.content = appName;

    let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) {
      icon = document.createElement("link");
      icon.rel = "icon";
      document.head.appendChild(icon);
    }
    // index.html already points to the standard icon; do not download it a second time.
    if (branding) icon.href = isB2B ? sizedBrandImage(uploadedFavicon, 128) || iconEndpoint : uploadedFavicon || iconEndpoint;

    let appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (!appleIcon) {
      appleIcon = document.createElement("link");
      appleIcon.rel = "apple-touch-icon";
      document.head.appendChild(appleIcon);
    }
    if (branding) appleIcon.href = uploadedFavicon || iconEndpoint;

    let manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifest) {
      manifest = document.createElement("link");
      manifest.rel = "manifest";
      document.head.appendChild(manifest);
    }
    manifest.href = `/manifest.webmanifest?v=6&app=${isB2B ? "b2b" : "admin"}`;
  }, [Boolean(branding), branding?.admin_favicon, branding?.b2b_favicon, branding?.dukkan_logo]);

  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <BrandingRuntime />
        <Suspense fallback={<RouteLoading />}>
          {isMarketplaceHost() ? <MarketplaceWebsite /> : isB2BHost() ? <B2BWebsite /> : <AppContent />}
        </Suspense>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
