import {
  LayoutDashboard,
  FileText,
  BarChart3,
  Users,
  Settings,
  LogOut,
  Package,
  Truck,
  Receipt,
  Sparkles,
  RotateCcw,
  ChevronDown,
  PackagePlus,
  Undo2,
  Boxes,
  ShoppingCart,
  ClipboardList,
  Home,
  WalletCards,
  Film,
  Bell,
  Megaphone,
  Network,
  Store,
  Headset,
  Timer,
  Clock3,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Link, useLocation } from "wouter";
import { BRAND } from "@/lib/brand";
import { apiRequest } from "@/lib/queryClient";
import { useBranding } from "@/hooks/use-branding";

const rmaItems = [
  { title: "Kayıtlar", url: "/kayitlar", icon: FileText },
  { title: "İstatistikler", url: "/istatistikler", icon: BarChart3 },
  { title: "Müşteriler", url: "/musteriler", icon: Users },
  { title: "Depolar", url: "/depolar", icon: Package },
  { title: "Tedarikçiler", url: "/tedarikciler", icon: Truck },
  { title: "Faturalar", url: "/faturalar", icon: Receipt },
  { title: "EDM e-Belge", url: "/edm", icon: Receipt },
];

const standaloneItems = [
  { title: "Çalışkan Dükkan", url: "/dukkan", icon: Store },
  { title: "Başvurular", url: "/basvurular", icon: ClipboardList },
  { title: "B2B Müşteriler", url: "/b2b-musteriler", icon: Users },
  { title: "WhatsApp Merkezi", url: "/whatsapp-kampanyalar", icon: Megaphone },
  { title: "Ödeme Ekranı", url: "/odeme-ekrani", icon: WalletCards },
  { title: "Reelsler", url: "/reelsler", icon: Film },
  { title: "Bildirimler", url: "/bildirimler", icon: Bell },
  { title: "Ayarlar", url: "/ayarlar", icon: Settings },
  { title: "Yapay Zeka", url: "/yapay-zeka", icon: Sparkles },
];

const operationItems = [
  { title: "Ürünler", url: "/urunler", icon: Package },
  { title: "İade İşlemleri", url: "/iade-islemleri", icon: Undo2 },
  { title: "Stok Durumu", url: "/stok-durumu", icon: Boxes },
  { title: "Siparişler", url: "/siparisler", icon: ShoppingCart },
];

export function AppSidebar({ username, role }: { username: string; role: string }) {
  const [location] = useLocation();
  const { setOpenMobile, isMobile, state } = useSidebar();
  const { data: branding } = useBranding();
  const onDukkan = location === "/dukkan" || location.startsWith("/dukkan/");
  const collapsed = !isMobile && state === "collapsed";
  const rmaActive = rmaItems.some((item) => location === item.url || location.startsWith("/kayit/"));

  return (
    <Sidebar collapsible={isMobile ? "offcanvas" : "icon"} className="shrink-0">
      <SidebarHeader className="border-b p-3">
        <div className="flex items-center gap-2.5 px-1">
          <img
            src={(onDukkan && branding?.dukkan_logo) || branding?.admin_logo || BRAND.logo}
            alt={onDukkan ? "Çalışkan Dükkan" : BRAND.name}
            width={38}
            height={38}
            className="h-10 w-10 rounded-lg border border-sidebar-border object-cover shrink-0"
          />
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <p className="truncate text-base font-bold tracking-tight leading-tight">{onDukkan ? "Çalışkan Dükkan" : BRAND.name}</p>
            <p className="truncate text-[11px] text-muted-foreground">Yönetim Merkezi</p>
          </div>
        </div>
        {role === "super_admin" ? (
        <Link href="/pazaryeri" onClick={() => setOpenMobile(false)} className={"mt-3 flex items-center gap-2 rounded-lg border px-3 py-3 text-xs font-bold transition group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2 "+(location.startsWith("/pazaryeri")?"border-amber-400 bg-amber-100 text-slate-950":"border-sidebar-border bg-sidebar-accent text-sidebar-foreground hover:border-amber-400")}>
          <Store className="h-4 w-4 shrink-0" />
          <span className="group-data-[collapsible=icon]:hidden">Pazaryeri Yönetim Paneli</span>
        </Link>
        ) : null}
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={location === "/"}>
                  <Link href="/" onClick={() => setOpenMobile(false)}>
                    <LayoutDashboard className="h-4 w-4" />
                    <span>Dashboard</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={location === "/ana-sayfa"}>
                  <Link href="/ana-sayfa" onClick={() => setOpenMobile(false)}>
                    <Home className="h-4 w-4" />
                    <span>Ana Sayfa</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <Collapsible defaultOpen={rmaActive && !collapsed}>
                <SidebarMenuItem>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton isActive={rmaActive} className="w-full">
                      <RotateCcw className="h-4 w-4" />
                      <span>RMA</span>
                      <ChevronDown className="ml-auto h-4 w-4 transition-transform data-[state=open]:rotate-180 group-data-[collapsible=icon]:hidden" />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="group-data-[collapsible=icon]:hidden">
                    <div className="ml-4 mt-1 space-y-1 border-l pl-3">
                      {rmaItems.map((item) => {
                        const active = location === item.url || (item.url === "/kayitlar" && location.startsWith("/kayit/"));
                        return (
                          <SidebarMenuButton key={item.title} asChild isActive={active} size="sm">
                            <Link href={item.url} onClick={() => setOpenMobile(false)}>
                              <item.icon className="h-3.5 w-3.5" />
                              <span>{item.title}</span>
                            </Link>
                          </SidebarMenuButton>
                        );
                      })}
                    </div>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>

              {standaloneItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild isActive={location === item.url || (item.url === "/basvurular" && location.startsWith("/basvurular/")) || (item.url === "/b2b-musteriler" && location.startsWith("/b2b-musteriler/"))}>
                    <Link href={item.url} onClick={() => setOpenMobile(false)}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

      </SidebarContent>

      <div className="shrink-0 border-t bg-sidebar p-2">
        <div className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground group-data-[collapsible=icon]:hidden">
          Araçlar
        </div>
        <SidebarMenu>
          {operationItems.map((item) => (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton asChild isActive={location === item.url}>
                <Link href={item.url} onClick={() => setOpenMobile(false)}>
                  <item.icon className="h-4 w-4" />
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
          <Collapsible defaultOpen={location.startsWith("/kampanyalar")}>
            <SidebarMenuItem>
              <CollapsibleTrigger asChild>
                <SidebarMenuButton isActive={location.startsWith("/kampanyalar")} className="w-full">
                  <Timer className="h-4 w-4"/>
                  <span>Kampanyalar</span>
                  <ChevronDown className="ml-auto h-4 w-4 transition-transform data-[state=open]:rotate-180 group-data-[collapsible=icon]:hidden"/>
                </SidebarMenuButton>
              </CollapsibleTrigger>
              <CollapsibleContent className="group-data-[collapsible=icon]:hidden">
                <div className="ml-4 mt-1 border-l pl-3">
                  <SidebarMenuButton asChild size="sm" isActive={location === "/kampanyalar/sureli"}>
                    <Link href="/kampanyalar/sureli" onClick={() => setOpenMobile(false)}>
                      <Clock3 className="h-3.5 w-3.5"/><span>Süreli Kampanyalar</span>
                    </Link>
                  </SidebarMenuButton>
                </div>
              </CollapsibleContent>
            </SidebarMenuItem>
          </Collapsible>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={location === "/meta"}>
              <Link href="/meta" onClick={()=>setOpenMobile(false)}>
                <Network className="h-4 w-4" />
                <span>Meta</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={location === "/destek"}>
              <Link href="/destek" onClick={() => setOpenMobile(false)}>
                <Headset className="h-4 w-4" />
                <span>Destek</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </div>

      <SidebarFooter className="shrink-0 border-t p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <div className="truncate text-sm font-medium">{username}</div>
            <div className="text-[11px] text-muted-foreground">Süper Admin</div>
          </div>
          <SidebarMenuButton
            type="button"
            className="w-auto"
            onClick={async () => {
              await apiRequest("POST", "/api/auth/logout");
              window.location.reload();
            }}
            aria-label="Çıkış yap"
          >
            <LogOut className="h-4 w-4" />
          </SidebarMenuButton>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
