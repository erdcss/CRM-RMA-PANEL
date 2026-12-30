import {useEffect,useState} from "react";
import {AnimatePresence,motion,useReducedMotion} from "framer-motion";
import {
  ChartColumn,
  LayoutDashboard,
  FileText,
  BarChart3,
  Users,
  Settings,
  LogOut,
  Package,
  Truck,
  Receipt,
  Calculator,
  Sparkles,
  RotateCcw,
  ChevronDown,
  ClipboardList,
  PanelsTopLeft,
  Smartphone,
  LayoutGrid,
  CircleDot,
  Images,
  WalletCards,
  Film,
  Bell, BellRing,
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

const layoutItems = [
  {title:"Mobil Ana Sayfa Bölümleri",url:"/ana-sayfa/mobil-bolumler",icon:Smartphone},
  {title:"Kategoriler",url:"/ana-sayfa/kategoriler",icon:LayoutGrid},
  {title:"Yuvarlak Alt Banner",url:"/ana-sayfa/yuvarlak-banner",icon:CircleDot},
  {title:"Ana Sayfa Mobil ve Masaüstü",url:"/ana-sayfa/bannerlar",icon:Images},
];

const rmaItems = [
  { title: "Kayıtlar", url: "/kayitlar", icon: FileText },
  { title: "İstatistikler", url: "/istatistikler", icon: BarChart3 },
  { title: "Müşteriler", url: "/musteriler", icon: Users },
  { title: "Depolar", url: "/depolar", icon: Package },
  { title: "Tedarikçiler", url: "/tedarikciler", icon: Truck },
];

const accountingItems = [
  { title: "Faturalar", url: "/faturalar", icon: Receipt },
  { title: "EDM e-Belge", url: "/edm", icon: FileText },
];

const standaloneItems = [
  { title: "Çalışkan Dükkan", url: "/dukkan", icon: Store },
  { title: "Başvurular", url: "/basvurular", icon: ClipboardList },
  { title: "B2B Müşteriler", url: "/b2b-musteriler", icon: Users },
  { title: "WhatsApp Merkezi", url: "/whatsapp-kampanyalar", icon: Megaphone },
  { title: "Ödeme Ekranı", url: "/odeme-ekrani", icon: WalletCards },
  { title: "Reelsler", url: "/reelsler", icon: Film },
  { title: "Bildirimler", url: "/bildirimler", icon: Bell },
  { title: "Stok Bildirim Talepleri", url: "/stok-bildirim-talepleri", icon: BellRing },
  { title: "Ayarlar", url: "/ayarlar", icon: Settings },
  { title: "Yapay Zeka", url: "/yapay-zeka", icon: Sparkles },
  { title: "Ürün Raporları", url: "/urun-raporlari", icon: ChartColumn },
];

export function AppSidebar({ username, role }: { username: string; role: string }) {
  const [location] = useLocation();
  const { setOpenMobile, isMobile, state, setOpen } = useSidebar();
  const { data: branding } = useBranding();
  const onDukkan = location === "/dukkan" || location.startsWith("/dukkan/");
  const collapsed = !isMobile && state === "collapsed";
  const layoutActive=location==="/ana-sayfa"||location.startsWith("/ana-sayfa/");
  const [layoutOpen,setLayoutOpen]=useState(layoutActive);
  const reduced=useReducedMotion();
  useEffect(()=>{if(layoutActive)setLayoutOpen(true);},[location,layoutActive]);
  const rmaActive = rmaItems.some((item) => location === item.url || location.startsWith("/kayit/"));
  const accountingActive = accountingItems.some(item => location === item.url || location.startsWith(item.url + "/"));
  const [accountingOpen,setAccountingOpen] = useState(accountingActive);
  useEffect(()=>{if(accountingActive)setAccountingOpen(true);},[location,accountingActive]);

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
                <SidebarMenuButton type="button" isActive={layoutActive} aria-expanded={layoutOpen&&!collapsed} aria-controls="app-layout-submenu" tooltip="Uygulama İçi Düzen" onClick={()=>{if(collapsed){setOpen(true);setLayoutOpen(true);}else setLayoutOpen(open=>!open);}}>
                  <PanelsTopLeft className="h-4 w-4"/>
                  <span>Uygulama İçi Düzen</span>
                  <ChevronDown className={"ml-auto h-4 w-4 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden "+(layoutOpen?"rotate-180":"")}/>
                </SidebarMenuButton>
                <AnimatePresence initial={false}>
                  {layoutOpen&&!collapsed&&<motion.div id="app-layout-submenu" initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}} transition={{duration:reduced?0:0.22,ease:"easeInOut"}} className="overflow-hidden">
                    <div className="ml-4 mt-1 space-y-1 border-l border-sidebar-border pl-2">
                      {layoutItems.map(item=><SidebarMenuButton key={item.url} asChild size="sm" isActive={location===item.url||(item.url==="/ana-sayfa/kategoriler"&&location.startsWith("/ana-sayfa/kategori/"))} className="h-auto min-h-8 py-1.5">
                        <Link href={item.url} onClick={()=>setOpenMobile(false)}><item.icon className="h-3.5 w-3.5 shrink-0"/><span className="!whitespace-normal !overflow-visible !text-clip leading-tight">{item.title}</span></Link>
                      </SidebarMenuButton>)}
                    </div>
                  </motion.div>}
                </AnimatePresence>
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

              <SidebarMenuItem>
                <SidebarMenuButton type="button" isActive={accountingActive} aria-expanded={accountingOpen&&!collapsed} aria-controls="app-accounting-submenu" tooltip="Muhasebe" onClick={()=>{if(collapsed){setOpen(true);setAccountingOpen(true);}else setAccountingOpen(open=>!open);}}>
                  <Calculator className="h-4 w-4"/>
                  <span>Muhasebe</span>
                  <ChevronDown className={"ml-auto h-4 w-4 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden "+(accountingOpen?"rotate-180":"")}/>
                </SidebarMenuButton>
                <AnimatePresence initial={false}>
                  {accountingOpen&&!collapsed&&<motion.div id="app-accounting-submenu" initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}} transition={{duration:reduced?0:0.22,ease:"easeInOut"}} className="overflow-hidden">
                    <div className="ml-4 mt-1 space-y-1 border-l pl-3">
                      {accountingItems.map(item=><SidebarMenuButton key={item.url} asChild size="sm" isActive={location===item.url||location.startsWith(item.url+"/")}>
                        <Link href={item.url} onClick={()=>setOpenMobile(false)}><item.icon className="h-3.5 w-3.5"/><span>{item.title}</span></Link>
                      </SidebarMenuButton>)}
                    </div>
                  </motion.div>}
                </AnimatePresence>
              </SidebarMenuItem>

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
