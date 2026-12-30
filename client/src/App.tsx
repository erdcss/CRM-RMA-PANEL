import { Switch, Route, Redirect, useLocation } from "wouter";
import { WorkspaceTabs } from "@/components/workspace-tabs";
import {useDukkanTextScaleRuntime} from "@/lib/dukkan-text-scale";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { ArrowLeft, RefreshCw, Store } from "lucide-react";
import {tryGoBack} from "@/lib/navigation-history";
import { NotificationCenter } from "@/components/notification-center";
import Dashboard from "@/pages/dashboard";
import Kayitlar from "@/pages/kayitlar";
import Istatistikler from "@/pages/istatistikler";
import Musteriler from "@/pages/musteriler";
import Ayarlar from "@/pages/ayarlar";
import AdminMeta from "@/pages/admin-meta";
import AdminTimedCampaigns from "@/pages/admin-timed-campaigns";
import AdminSupport from "@/pages/admin-support";
import Depolar from "@/pages/depolar";
import Tedarikciler from "@/pages/tedarikciler";
import Faturalar from "@/pages/faturalar";
import AdminEdm from "@/pages/admin-edm";
import KayitDetay from "@/pages/kayit-detay";
import NotFound from "@/pages/not-found";
import Login from "@/pages/login";
import Yoneticiler from "@/pages/yoneticiler";
import YapayZeka from "@/pages/yapay-zeka";
import AdminProductAdd from "@/pages/admin-product-add";
import AdminProducts from "@/pages/admin-products";
import AdminProductAiImport from "@/pages/admin-product-ai-import";
import AdminProductEdit from "@/pages/admin-product-edit";
import AdminReturns from "@/pages/admin-returns";
import AdminStock from "@/pages/admin-stock";
import AdminOrders from "@/pages/admin-orders";
import AdminOrderDetail from "@/pages/admin-order-detail";
import AdminApplications from "@/pages/admin-applications";
import AdminB2BCustomers from "@/pages/admin-b2b-customers";
import AdminWhatsAppCampaigns from "@/pages/admin-whatsapp-campaigns";
import AdminB2BCustomerDetail from "@/pages/admin-b2b-customer-detail";
import AdminHomepage from "@/pages/admin-homepage";
import AdminCategoryEdit from "@/pages/admin-category-edit";
import AdminPaymentSettingsPage from "@/pages/admin-payment-settings";
import AdminReels from "@/pages/admin-reels";
import AdminNotifications from "@/pages/admin-notifications";
import AdminStockAlerts from "@/pages/admin-stock-alerts";
import AdminProductReports from "@/pages/admin-product-reports";
import Dukkan from "@/pages/dukkan";
import DukkanProductEdit from "@/pages/dukkan-product-edit";
import DukkanCariEdit from "@/pages/dukkan-cari-edit";
import DukkanSalesInvoiceEdit from "@/pages/dukkan-sales-invoice-edit";
import DukkanLogin from "@/pages/dukkan-login";
import B2BStorefront from "@/pages/b2b-storefront";
import B2BRoundCampaign from "@/pages/b2b-round-campaign";
import B2BCategoryPage, { B2BCategoriesDirectory } from "@/pages/b2b-categories";
import B2BProductPage from "@/pages/b2b-product";
import B2BLogin from "@/pages/b2b-login";
import B2BRegister from "@/pages/b2b-register";
import B2BAccount from "@/pages/b2b-account";
import B2BOrders from "@/pages/b2b-orders";
import B2BPaymentPage from "@/pages/b2b-payment";
import B2BSupport from "@/pages/b2b-support";
import B2BPrivacyPage from "@/pages/b2b-privacy";
import B2BTermsPage from "@/pages/b2b-terms";
import B2BInfoPage from "@/pages/b2b-info";
import { B2BDistanceSalesPage, B2BDeliveryReturnsPage } from "@/pages/b2b-commerce-legal";
import AdminMarketplace from "@/pages/admin-marketplace";
import MarketplaceSeller from "@/pages/marketplace-seller";
import MarketplaceSellerProduct from "@/pages/marketplace-seller-product";
import { MarketplaceDirectory, MarketplaceShop, MarketplaceBuyerInbox, MarketplaceProduct, MarketplaceReels } from "@/pages/marketplace-public";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBranding } from "@/hooks/use-branding";
import { trackSession } from "@/lib/analytics";
import { B2BMetaPixelConsent } from "@/components/meta-pixel-consent";
import { B2BBottomNav } from "@/components/b2b-bottom-nav";
import { B2BMobilePullToRefresh } from "@/components/b2b-mobile-pull-to-refresh";
import { B2BMobileDownloadHeader } from "@/components/b2b-footer";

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
      <Route path="/edm" component={AdminEdm} />
      <Route path="/ayarlar" component={Ayarlar} />
      <Route path="/meta" component={AdminMeta} />
      <Route path="/kampanyalar/sureli" component={AdminTimedCampaigns} />
      <Route path="/destek" component={AdminSupport} />
      <Route path="/yoneticiler" component={Yoneticiler} />
      <Route path="/yapay-zeka" component={YapayZeka} />
      <Route path="/urun-raporlari" component={AdminProductReports} />
      <Route path="/urunler" component={AdminProducts} />
      <Route path="/urunler/ekle" component={AdminProductAdd} />
      <Route path="/urunler/ai-aktar" component={AdminProductAiImport} />
      <Route path="/urunler/:id" component={AdminProductEdit} />
      <Route path="/urun-ekle" component={AdminProductAdd} />
      <Route path="/iade-islemleri" component={AdminReturns} />
      <Route path="/stok-durumu" component={AdminStock} />
      <Route path="/siparisler/:id">{params => <AdminOrderDetail orderId={params.id} />}</Route>
      <Route path="/siparisler">{() => <AdminOrders />}</Route>
      <Route path="/basvurular/:id">{(params) => <AdminB2BCustomerDetail id={params.id} source="application" />}</Route>
      <Route path="/basvurular" component={AdminApplications} />
      <Route path="/b2b-musteriler/:id">{(params) => <AdminB2BCustomerDetail id={params.id} source="customer" />}</Route>
      <Route path="/b2b-musteriler" component={AdminB2BCustomers} />
      <Route path="/whatsapp-kampanyalar" component={AdminWhatsAppCampaigns} />
      <Route path="/ana-sayfa/kategori/:category" component={AdminCategoryEdit} />
      <Route path="/ana-sayfa/mobil-bolumler"><AdminHomepage key="sections" section="sections"/></Route>
      <Route path="/ana-sayfa/kategoriler"><AdminHomepage key="categories" section="categories"/></Route>
      <Route path="/ana-sayfa/yuvarlak-banner"><AdminHomepage key="campaign" section="campaign"/></Route>
      <Route path="/ana-sayfa/bannerlar"><AdminHomepage key="banners" section="banners"/></Route>
      <Route path="/ana-sayfa"><Redirect to="/ana-sayfa/mobil-bolumler" replace/></Route>
      <Route path="/odeme-ekrani" component={AdminPaymentSettingsPage} />
      <Route path="/reelsler" component={AdminReels} />
      <Route path="/bildirimler" component={AdminNotifications} />
      <Route path="/stok-bildirim-talepleri" component={AdminStockAlerts} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AppContent() {
  // The restricted store-manager branch needs to react to SPA route changes.
  const [appPath] = useLocation();
  const dukkanPath=appPath.split("?")[0];
  const mobileDukkan=dukkanPath==="/dukkan"||dukkanPath==="/dukkan/urunler/yeni";
  const {data:dukkanBranding}=useBranding();
  const dukkanMobileBrand=<div className="flex min-w-0 flex-1 items-center gap-2 md:hidden">{dukkanBranding?.dukkan_logo?<img src={dukkanBranding.dukkan_logo} alt="" className="h-9 w-9 shrink-0 rounded-xl object-contain"/>:<Store className="h-8 w-8 shrink-0 text-[#125a99]"/>}<span className="min-w-0 truncate text-sm font-extrabold tracking-tight">Çalışkan Dükkan</span></div>;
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
          <div className="flex h-dvh max-h-dvh min-w-0 flex-col overflow-hidden">
            {mobileDukkan&&<header className="flex shrink-0 items-center gap-1 border-b bg-background px-3 pb-2 pt-[max(8px,env(safe-area-inset-top))] md:hidden">{dukkanMobileBrand}<ThemeToggle/></header>}
            <div className={mobileDukkan?"hidden md:contents":"contents"}><WorkspaceTabs key={user.id + ":dukkan"} userId={user.id} restricted /></div>
            <div className="flex-1 min-h-0 overflow-auto">
          {/^\/dukkan\/urunler\/\d+$/.test(dukkanPath)
            ? <DukkanProductEdit id={dukkanPath.split("/").pop()||""}/>
            : /^\/dukkan\/faturalar\/(?:archive-)?\d+$/.test(dukkanPath)
              ? <DukkanSalesInvoiceEdit id={dukkanPath.split("/").pop()||""}/>
              : /^\/dukkan\/cariler\/(?:new|\d+)$/.test(dukkanPath)
                ? <DukkanCariEdit id={dukkanPath.split("/").pop()||""}/>
                : <Dukkan />}
            </div>
          </div>
        ) : user && ["super_admin", "admin"].includes(user.role) ? (
          <SidebarProvider className="!h-dvh !min-h-0 max-h-dvh overflow-clip" defaultOpen={typeof document === "undefined" || !document.cookie.split(";").some(item => item.trim() === "sidebar_state=false")} style={style as React.CSSProperties}>
            <div className="flex h-dvh max-h-dvh min-h-0 w-full overflow-clip">
              <AppSidebar username={user.username} role={user.role} />
              <div className="flex h-full flex-col flex-1 min-w-0 min-h-0 overflow-clip">
                <header className={mobileDukkan?"flex min-w-0 items-center justify-between gap-1 border-b shrink-0 bg-background px-3 pb-2 pt-[max(8px,env(safe-area-inset-top))] md:p-4 md:pt-[max(1rem,env(safe-area-inset-top))]":"flex items-center justify-between p-4 border-b shrink-0 pt-[max(1rem,env(safe-area-inset-top))]"}>
                   {mobileDukkan&&dukkanMobileBrand}
                  <SidebarTrigger className={mobileDukkan?"order-last shrink-0 md:order-none":"shrink-0"} aria-label="Sol menüyü aç veya kapat" data-testid="button-sidebar-toggle" />
                  <div className={mobileDukkan?"flex shrink-0 items-center gap-1 md:gap-2":"flex items-center gap-2"}>
                    <button type="button" aria-label="Önceki sayfaya dön" title="Önceki sayfaya dön" className={(mobileDukkan?"hidden md:inline-flex":"inline-flex")+" h-9 w-9 items-center justify-center rounded-md border hover:bg-accent"} onClick={()=>{tryGoBack();}}><ArrowLeft className="h-4 w-4"/></button>
                    <button type="button" aria-label="Programı yenile" title="Programı yenile" data-testid="button-program-refresh"
                      className={(mobileDukkan?"hidden md:inline-flex":"inline-flex")+" h-9 w-9 shrink-0 items-center justify-center rounded-md border bg-background text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"}
                      onClick={()=>{if(window.confirm("Program yenilensin mi? Kaydedilmemiş değişiklikler kaybolabilir."))window.location.reload();}}>
                      <RefreshCw className="h-4 w-4" aria-hidden="true"/>
                    </button>
                    <NotificationCenter />
                    <ThemeToggle />
                  </div>
                </header>
                <div className={mobileDukkan?"hidden md:contents":"contents"}><WorkspaceTabs key={user.id + ":admin"} userId={user.id} /></div>
                <div className="relative flex-1 min-h-0 min-w-0 overflow-clip" data-testid="admin-route-viewport">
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
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>(".b2b-site");
    if (scroller) scroller.scrollTop = 0;
  }, [routePath]);
  useEffect(() => {
    document.title = "Çalışkan B2B";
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
    <div className={`b2b-site h-dvh min-h-0 overflow-x-hidden overflow-y-auto overscroll-y-contain ${hideBottomNav ? "pb-0" : "pb-[calc(106px+env(safe-area-inset-bottom,0px))] md:pb-[116px]"}`}>
      <B2BMetaPixelConsent />
      <B2BMobileDownloadHeader />
      <B2BMobilePullToRefresh />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={routePath}
          initial={reduceMotion ? false : { opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0, transitionEnd: { transform: "none" } }}
          exit={reduceMotion ? undefined : { opacity: 0, x: -10 }}
          transition={{ duration: reduceMotion ? 0 : 0.20, ease: "easeOut" }}
        >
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
        <Route path="/hakkimizda" component={B2BInfoPage} />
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
    icon.href = uploadedFavicon || iconEndpoint;

    let appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (!appleIcon) {
      appleIcon = document.createElement("link");
      appleIcon.rel = "apple-touch-icon";
      document.head.appendChild(appleIcon);
    }
    appleIcon.href = uploadedFavicon || iconEndpoint;

    let manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifest) {
      manifest = document.createElement("link");
      manifest.rel = "manifest";
      document.head.appendChild(manifest);
    }
    manifest.href = `/manifest.webmanifest?v=6&app=${isB2B ? "b2b" : "admin"}`;
  }, [branding?.admin_favicon, branding?.b2b_favicon, branding?.dukkan_logo]);

  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <BrandingRuntime />
        {isMarketplaceHost() ? <MarketplaceWebsite /> : isB2BHost() ? <B2BWebsite /> : <AppContent />}
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
