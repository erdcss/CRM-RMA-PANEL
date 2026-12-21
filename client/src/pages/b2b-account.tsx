import { FormEvent, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  CreditCard,
  FileText,
  Headphones,
  LockKeyhole,
  LogOut,
  MapPin,
  Plus,
  Pencil,
  RotateCcw,
  Save,
  Settings,
  Trash2,
} from "lucide-react";

import { B2BHeader } from "@/components/b2b-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type Tab = "company" | "addresses" | "payments" | "returns" | "invoices" | "support" | "settings";

type Account = {
  id: number;
  email: string | null;
  companyName: string | null;
  firstName: string | null;
  lastName: string | null;
  companyCategory: string | null;
  taxNumber: string | null;
  taxOffice: string | null;
};

type Address = {
  id: number;
  title: string;
  recipient: string | null;
  phone: string | null;
  city: string | null;
  district: string | null;
  address_line: string;
  postal_code: string | null;
  is_default: boolean;
};

const tabs: Array<{ key: Tab; label: string; icon: typeof Building2 }> = [
  { key: "company", label: "Firma Bilgilerim", icon: Building2 },
  { key: "addresses", label: "Kayıtlı Adreslerim", icon: MapPin },
  { key: "payments", label: "Ödeme Bilgilerim", icon: CreditCard },
  { key: "returns", label: "İade İşlemleri", icon: RotateCcw },
  { key: "invoices", label: "Fatura İşlemleri", icon: FileText },
  { key: "support", label: "Destek Hattı", icon: Headphones },
  { key: "settings", label: "Ayarlar", icon: Settings },
];

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "include" });
  if (response.status === 401 || response.status === 403) {
    window.location.assign("/uye-girisi?from=hesabim");
    throw new Error("Oturum gerekli");
  }
  if (!response.ok) throw new Error("Veri alınamadı");
  return response.json();
}

export default function B2BAccount() {
  const { toast } = useToast();
  const query = new URLSearchParams(window.location.search);
  const requestedTab = query.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(
    requestedTab && tabs.some((item) => item.key === requestedTab)
      ? requestedTab
      : "company",
  );

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-slate-950">
      <B2BHeader />
      <main className="mx-auto max-w-6xl px-4 py-5 sm:py-6">
        <div className="mb-4">
          <h1 className="text-xl font-black">Hesabım</h1>
          <p className="mt-1 text-sm text-slate-500">Firma hesabınızı ve B2B işlemlerinizi yönetin.</p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="h-fit rounded-2xl border bg-white p-2">
            {tabs.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${tab === item.key ? "bg-slate-950 text-white" : "hover:bg-slate-100"}`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={async () => {
                await apiRequest("POST", "/api/auth/logout");
                queryClient.clear();
                window.location.assign("/");
              }}
              className="mt-2 flex w-full items-center gap-3 border-t px-3 py-3 text-left text-sm font-medium text-slate-500 hover:text-slate-950"
            >
              <LogOut className="h-4 w-4" />
              Çıkış Yap
            </button>
          </aside>

          <section className="min-w-0">
            {tab === "company" ? <CompanyPanel toast={toast} /> : null}
            {tab === "addresses" ? <AddressesPanel toast={toast} /> : null}
            {tab === "payments" ? <PaymentsPanel /> : null}
            {tab === "returns" ? <ReturnsPanel /> : null}
            {tab === "invoices" ? <InvoicesPanel /> : null}
            {tab === "support" ? <SupportPanel toast={toast} /> : null}
            {tab === "settings" ? <SettingsPanel toast={toast} /> : null}
          </section>
        </div>
      </main>
    </div>
  );
}

function Panel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border bg-white shadow-sm">
      <div className="border-b p-4 sm:p-5">
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}

function CompanyPanel({ toast }: { toast: ReturnType<typeof useToast>["toast"] }) {
  const { data, isLoading } = useQuery<Account>({
    queryKey: ["/api/b2b/account"],
    queryFn: () => getJson("/api/b2b/account"),
  });
  const [draft, setDraft] = useState<Partial<Account> | null>(null);
  const form = draft || data;

  if (isLoading || !form) return <Panel title="Firma Bilgilerim" description="Firma hesabınız yükleniyor."><div className="text-sm text-slate-500">Yükleniyor…</div></Panel>;

  return (
    <Panel title="Firma Bilgilerim" description="Başvuru sırasında kaydedilen firma bilgilerinizi görüntüleyin ve güncelleyin.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Firma adı"><Input value={form.companyName || ""} onChange={(e) => setDraft({ ...form, companyName: e.target.value })} /></Field>
        <Field label="Firma kategorisi"><Input value={form.companyCategory || ""} onChange={(e) => setDraft({ ...form, companyCategory: e.target.value })} /></Field>
        <Field label="Ad"><Input value={form.firstName || ""} onChange={(e) => setDraft({ ...form, firstName: e.target.value })} /></Field>
        <Field label="Soyad"><Input value={form.lastName || ""} onChange={(e) => setDraft({ ...form, lastName: e.target.value })} /></Field>
        <Field label="E-posta"><Input value={form.email || ""} readOnly className="bg-slate-50" /></Field>
        <Field label="Vergi numarası"><Input value={form.taxNumber || ""} readOnly className="bg-slate-50" /></Field>
        <Field label="Vergi dairesi"><Input value={form.taxOffice || "Otomatik doğrulama bekliyor"} readOnly className="bg-slate-50" /></Field>
      </div>
      <div className="mt-5 flex justify-end">
        <Button
          onClick={async () => {
            try {
              await apiRequest("PATCH", "/api/b2b/account", {
                companyName: form.companyName,
                companyCategory: form.companyCategory,
                firstName: form.firstName,
                lastName: form.lastName,
              });
              await queryClient.invalidateQueries({ queryKey: ["/api/b2b/account"] });
              setDraft(null);
              toast({ title: "Firma bilgileri güncellendi" });
            } catch (error) {
              toast({ title: "Kaydedilemedi", description: error instanceof Error ? error.message : "Hata oluştu", variant: "destructive" });
            }
          }}
        >
          <Save className="mr-2 h-4 w-4" /> Kaydet
        </Button>
      </div>
    </Panel>
  );
}

function AddressesPanel({ toast }: { toast: ReturnType<typeof useToast>["toast"] }) {
  const { data = [] } = useQuery<Address[]>({
    queryKey: ["/api/b2b/addresses"],
    queryFn: () => getJson("/api/b2b/addresses"),
  });
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ title: "Teslimat Adresi", recipient: "", phone: "", city: "", district: "", addressLine: "", postalCode: "" });

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await apiRequest(
        editingId ? "PATCH" : "POST",
        editingId ? `/api/b2b/addresses/${editingId}` : "/api/b2b/addresses",
        form,
      );
      await queryClient.invalidateQueries({ queryKey: ["/api/b2b/addresses"] });
      setOpen(false);
      setEditingId(null);
      setForm({ title: "Teslimat Adresi", recipient: "", phone: "", city: "", district: "", addressLine: "", postalCode: "" });
      toast({ title: editingId ? "Adres güncellendi" : "Adres eklendi" });
    } catch (error) {
      toast({ title: "Adres kaydedilemedi", description: error instanceof Error ? error.message : "Hata oluştu", variant: "destructive" });
    }
  }

  return (
    <Panel title="Kayıtlı Adreslerim" description="Teslimat ve fatura işlemlerinde kullanacağınız adresleri yönetin.">
      <div className="mb-4 flex justify-end">
        <Button
          variant="outline"
          onClick={() => {
            setEditingId(null);
            setForm({ title: "Teslimat Adresi", recipient: "", phone: "", city: "", district: "", addressLine: "", postalCode: "" });
            setOpen((value) => !value);
          }}
        ><Plus className="mr-2 h-4 w-4" /> Yeni Adres</Button>
      </div>

      {open ? (
        <form onSubmit={submit} className="mb-5 grid gap-3 rounded-xl border bg-slate-50 p-4 sm:grid-cols-2">
          <Input placeholder="Adres başlığı" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <Input placeholder="Teslim alacak kişi" value={form.recipient} onChange={(e) => setForm({ ...form, recipient: e.target.value })} />
          <Input placeholder="Telefon" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Input placeholder="İl" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          <Input placeholder="İlçe" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} />
          <Input placeholder="Posta kodu" value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} />
          <div className="sm:col-span-2"><Input placeholder="Açık adres" value={form.addressLine} onChange={(e) => setForm({ ...form, addressLine: e.target.value })} required /></div>
          <div className="sm:col-span-2 flex justify-end"><Button type="submit">{editingId ? "Adresi Güncelle" : "Adresi Kaydet"}</Button></div>
        </form>
      ) : null}

      {data.length === 0 ? <Empty text="Henüz kayıtlı adresiniz yok." /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.map((address) => (
            <div key={address.id} className="rounded-xl border p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">{address.title}</div>
                  <div className="mt-2 text-sm text-slate-600">{address.address_line}</div>
                  <div className="mt-1 text-xs text-slate-500">{[address.district, address.city, address.postal_code].filter(Boolean).join(" / ")}</div>
                </div>
                <div className="flex items-center">
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      setEditingId(address.id);
                      setForm({
                        title: address.title || "Teslimat Adresi",
                        recipient: address.recipient || "",
                        phone: address.phone || "",
                        city: address.city || "",
                        district: address.district || "",
                        addressLine: address.address_line || "",
                        postalCode: address.postal_code || "",
                      });
                      setOpen(true);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={async () => {
                      await apiRequest("DELETE", `/api/b2b/addresses/${address.id}`);
                      await queryClient.invalidateQueries({ queryKey: ["/api/b2b/addresses"] });
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function PaymentsPanel() {
  const { toast } = useToast();
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const { data = [] } = useQuery<any[]>({
    queryKey: ["/api/b2b/payment-methods"],
    queryFn: () => getJson("/api/b2b/payment-methods"),
  });
  async function deleteCard(item: {id:number;last4?:string}) {
    if (!window.confirm(`•••• ${item.last4 || "••••"} ile biten kayıtlı kart silinsin mi?`)) return;
    setDeletingId(item.id);
    try {
      await apiRequest("DELETE", `/api/b2b/payment-methods/${item.id}`);
      await queryClient.invalidateQueries({ queryKey: ["/api/b2b/payment-methods"] });
      toast({ title: "Kayıtlı kart kaldırıldı" });
    } catch (error) {
      toast({ title: "Kart silinemedi", description: error instanceof Error ? error.message : "Lütfen tekrar deneyin", variant: "destructive" });
    } finally { setDeletingId(null); }
  }
  return (
    <Panel title="Ödeme Bilgilerim" description="Yalnızca kartın son dört rakamı görüntülenir. Kart numarası veya CVV saklanmaz.">
      {data.length === 0 ? <Empty text="Henüz kayıtlı ödeme yöntemi yok." /> : (
        <div className="space-y-3">{data.map((item) =>
          <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border p-4">
            <div className="flex items-center gap-3 font-medium">
              <CreditCard className="h-5 w-5" />
              <span>{item.brand || item.provider} •••• {item.last4}</span>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={deletingId === item.id} onClick={() => void deleteCard(item)}>
              <Trash2 className="mr-1 h-4 w-4" /> Sil
            </Button>
          </div>)}
        </div>
      )}
    </Panel>
  );
}

function ReturnsPanel() {
  const { data = [] } = useQuery<any[]>({ queryKey: ["/api/b2b/my-returns"], queryFn: () => getJson("/api/b2b/my-returns") });
  return <Panel title="İade İşlemleri" description="İade taleplerinizi ve mevcut durumlarını takip edin.">{data.length ? <SimpleRows rows={data} /> : <Empty text="Henüz iade işleminiz yok." />}</Panel>;
}

type CustomerInvoice = {
  id: number | string;
  invoice_number?: string | null;
  order_number?: string | null;
  total_amount?: string | number | null;
  download_url?: string | null;
  created_at?: string | null;
  source?: string | null;
};
const invoiceKind = (source?: string | null) =>
  source === "edm" ? "e-Fatura / e-Arşiv" : source === "dukkan" ? "Satış faturası" : "Fatura";
function InvoicesPanel() {
  const { data = [] } = useQuery<CustomerInvoice[]>({ queryKey: ["/api/b2b/my-invoices"], queryFn: () => getJson("/api/b2b/my-invoices") });
  return (
    <Panel title="Fatura İşlemleri" description="Hesabınıza ait faturaları görüntüleyin ve PDF olarak indirin.">
      {data.length ? (
        <div className="space-y-2">
          {data.map((invoice) => {
            const fileUrl = `/api/b2b/invoices/${encodeURIComponent(String(invoice.id))}/file`;
            const hasFile = typeof invoice.download_url === "string" && invoice.download_url.startsWith("/api/b2b/invoices/");
            return (
              <div key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-sm">
                <div className="min-w-0">
                  <div className="font-semibold">{invoice.invoice_number || `Fatura #${invoice.id}`}</div>
                  <div className="mt-1 text-slate-500">
                    {[invoiceKind(invoice.source), invoice.order_number ? `Sipariş ${invoice.order_number}` : "",
                      invoice.created_at ? new Date(invoice.created_at).toLocaleDateString("tr-TR") : ""].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {invoice.total_amount != null ? (
                    <span className="font-semibold">
                      {Number(invoice.total_amount).toLocaleString("tr-TR", { style: "currency", currency: "TRY" })}
                    </span>
                  ) : null}
                  {hasFile ? (
                    <Button asChild type="button" variant="outline" size="sm">
                      <a href={fileUrl} target="_blank" rel="noopener noreferrer">
                        <FileText className="mr-1 h-4 w-4" /> PDF
                      </a>
                    </Button>
                  ) : (
                    <span className="text-xs text-slate-500">PDF yüklenmedi</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Empty text="Henüz fatura kaydınız yok." />
      )}
    </Panel>
  );
}

type CustomerSupportTicket = {
  id:number;subject:string;message:string;status:string;
  created_at?:string;updated_at?:string;last_message?:string;reply_count?:number;
};
type CustomerSupportConversation = {
  ticket:CustomerSupportTicket;
  messages:Array<{id:number;sender_role:"admin"|"customer";message:string;created_at:string}>;
};
function supportStatusTr(status?:string|null){
  return status==="answered"?"Yanıtlandı":
    ["closed","resolved","done"].includes(status||"")?"Kapalı":"Açık";
}
function SupportPanel({ toast }: { toast: ReturnType<typeof useToast>["toast"] }) {
  const { data = [] } = useQuery<CustomerSupportTicket[]>({
    queryKey: ["/api/b2b/support"],
    queryFn: () => getJson("/api/b2b/support"),
    refetchInterval: 20_000,
  });
  const orderNumber = new URLSearchParams(window.location.search).get("order") || "";
  const [subject, setSubject] = useState(orderNumber ? `Sipariş desteği · ${orderNumber}` : "");
  const [message, setMessage] = useState(
    orderNumber ? `${orderNumber} numaralı siparişim hakkında destek almak istiyorum.` : "",
  );
  const [selectedTicket,setSelectedTicket]=useState<number|null>(null);
  const [reply,setReply]=useState("");
  const [sending,setSending]=useState(false);
  const {data:conversation,isLoading:loadingConversation}=useQuery<CustomerSupportConversation>({
    queryKey:["/api/b2b/support",selectedTicket],
    queryFn:()=>getJson(`/api/b2b/support/${selectedTicket}`),
    enabled:selectedTicket!==null,
    refetchInterval:selectedTicket===null?false:15_000,
  });

  // Closed conversations disappear when the active support list refreshes.
  // Messages stay in the protected super-admin archive on the server.
  useEffect(() => {
    if(selectedTicket!==null && !data.some(ticket=>ticket.id===selectedTicket)){
      setSelectedTicket(null);
      setReply("");
    }
  },[data,selectedTicket]);

  return (
    <Panel title="Destek Hattı" description="Yeni destek talebi oluşturun veya önceki taleplerinizde destek ekibimizle yazışın.">
      <form
        className="space-y-3"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await apiRequest("POST", "/api/b2b/support", { subject, message });
            setSubject("");
            setMessage("");
            await queryClient.invalidateQueries({ queryKey: ["/api/b2b/support"] });
            toast({ title: "Destek talebi oluşturuldu" });
          } catch (error) {
            toast({ title: "Talep gönderilemedi", description: error instanceof Error ? error.message : "Hata oluştu", variant: "destructive" });
          }
        }}
      >
        <Input placeholder="Konu" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={180} required />
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={4000}
          placeholder="Mesajınızı yazın"
          className="min-h-28 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
          required
        />
        <div className="flex justify-end"><Button type="submit">Destek Talebi Gönder</Button></div>
      </form>

      <div className="mt-7 border-t pt-5">
        <h3 className="text-base font-bold">Destek Görüşmelerim</h3>
        {!data.length ? <p className="mt-2 text-sm text-slate-500">Henüz destek talebiniz bulunmuyor.</p> : null}
        <div className="mt-3 grid gap-3">
          {data.map(ticket=>(
            <button key={ticket.id} type="button" onClick={()=>{setSelectedTicket(current=>current===ticket.id?null:ticket.id);setReply("");}}
              className={`w-full rounded-xl border p-4 text-left transition-colors hover:border-amber-400 ${selectedTicket===ticket.id?"border-amber-400 bg-amber-50":"bg-white"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{ticket.subject}</p>
                  <p className="mt-1 line-clamp-2 text-sm text-slate-600">{ticket.last_message||ticket.message}</p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                  {supportStatusTr(ticket.status)}
                </span>
              </div>
              <span className="mt-2 block text-xs text-slate-400">
                {new Date(ticket.updated_at||ticket.created_at||"").toLocaleString("tr-TR")}
              </span>
            </button>
          ))}
        </div>
      </div>

      {selectedTicket!==null?(
        <section className="mt-5 rounded-2xl border bg-slate-50 p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h3 className="font-bold">Destek Yazışması #{selectedTicket}</h3>
              <p className="text-xs text-slate-500">Destek ekibiyle güvenli mesajlaşma</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={()=>setSelectedTicket(null)}>Kapat</Button>
          </div>
          {loadingConversation&&!conversation?<p className="text-sm text-slate-500">Mesajlar yükleniyor…</p>:null}
          {conversation?.ticket?.id===selectedTicket?(
            <>
              <div className="max-h-96 space-y-3 overflow-y-auto rounded-xl bg-white p-3">
                {[{
                  id:-1,sender_role:"customer" as const,
                  message:conversation.ticket.message,
                  created_at:conversation.ticket.created_at||"",
                },...conversation.messages].map(item=>(
                  <div key={item.id} className={`flex ${item.sender_role==="admin"?"justify-start":"justify-end"}`}>
                    <div className={`max-w-[90%] rounded-xl px-4 py-3 text-sm ${item.sender_role==="admin"?"bg-green-50 text-green-950":"bg-slate-100 text-slate-900"}`}>
                      <p className="mb-1 text-xs font-bold">{item.sender_role==="admin"?"Çalışkan B2B Destek":"Siz"}</p>
                      <p className="whitespace-pre-wrap break-words">{item.message}</p>
                      <p className="mt-1 text-[11px] opacity-60">{new Date(item.created_at).toLocaleString("tr-TR")}</p>
                    </div>
                  </div>
                ))}
              </div>
              {conversation.ticket.status==="closed"?(
                <p className="mt-3 text-sm text-slate-500">Bu destek talebi kapatıldı.</p>
              ):(
                <form className="mt-3 space-y-2" onSubmit={async event=>{
                  event.preventDefault();
                  if(reply.trim().length<2||sending)return;
                  setSending(true);
                  try{
                    await apiRequest("POST",`/api/b2b/support/${selectedTicket}/messages`,{message:reply.trim()});
                    setReply("");
                    await Promise.all([
                      queryClient.invalidateQueries({queryKey:["/api/b2b/support",selectedTicket]}),
                      queryClient.invalidateQueries({queryKey:["/api/b2b/support"]}),
                    ]);
                    toast({title:"Mesajınız gönderildi"});
                  }catch(error){
                    toast({title:"Mesaj gönderilemedi",description:error instanceof Error?error.message:"Hata oluştu",variant:"destructive"});
                  }finally{setSending(false);}
                }}>
                  <textarea value={reply} onChange={event=>setReply(event.target.value)}
                    maxLength={4000} placeholder="Destek ekibine yanıt yazın…"
                    className="min-h-24 w-full rounded-xl border bg-white p-3 text-sm outline-none focus:ring-2 focus:ring-amber-400"/>
                  <div className="flex justify-end">
                    <Button type="submit" disabled={sending||reply.trim().length<2}>{sending?"Gönderiliyor…":"Mesaj Gönder"}</Button>
                  </div>
                </form>
              )}
            </>
          ):null}
        </section>
      ):null}
    </Panel>
  );
}

function WhatsAppPreferenceRow({toast,kind}:{toast:ReturnType<typeof useToast>["toast"];kind:"marketing"|"approval"}){
  const approval=kind==="approval";
  const label=approval?"WhatsApp firma onayı ve ilk giriş bildirimlerine izin ver":"WhatsApp kampanya bildirimlerine izin ver";
  const key=["/api/b2b/account/whatsapp-"+kind];
  const preference=useQuery<{optedIn:boolean;updatedAt:string|null}>({
    queryKey:key,queryFn:()=>getJson(key[0]),staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true,
  });
  const [saving,setSaving]=useState(false);
  const update=async(optedIn:boolean)=>{
    if(saving||!preference.data)return;
    setSaving(true);
    try{
      const response=await apiRequest("PATCH",key[0],{optedIn,source:"web_settings"});
      queryClient.setQueryData(key,await response.json());
      toast({title:(approval?"WhatsApp firma onay izni":"WhatsApp kampanya izni")+(optedIn?" açıldı":" kapatıldı")});
    }catch(e){toast({title:"Tercih kaydedilemedi",description:e instanceof Error?e.message:"Tekrar deneyin.",variant:"destructive"});await preference.refetch();}
    finally{setSaving(false);}
  };
  return <div className="flex items-start justify-between gap-4 rounded-xl border p-4">
      <div className="min-w-0 flex-1 space-y-2">
        <Label htmlFor={"whatsapp-"+kind+"-opt-in"} className="text-sm font-bold">{label}</Label>
        <p className="text-sm text-slate-500">{approval?"Çalışkan B2B firma başvurumun sonucu ve ilk giriş bilgilendirmesi için kayıtlı cep telefonuma WhatsApp üzerinden mesaj gönderilmesini kabul ediyorum. Bu izin isteğe bağlıdır ve pazarlama izninden ayrıdır. Dilediğiniz zaman buradan kapatabilirsiniz.":"Çalışkan B2B tarafından WhatsApp üzerinden yeni ürün, tanıtım, indirim ve kampanya mesajları almayı kabul ediyorum. Bu izin isteğe bağlıdır. Dilediğiniz zaman buradan kapatabilir veya WhatsApp'tan DUR yazabilirsiniz."}</p>
        <p className="text-xs text-slate-500">{approval?"Bu tercih kampanya iznini değiştirmez. İzin açmak tek başına mesaj göndermez.":"Firma onayı ve hizmet bildirimlerinden ayrıdır."}</p>
        {preference.isError?<Button type="button" size="sm" variant="outline" onClick={()=>void preference.refetch()}>Tekrar dene</Button>:<p aria-live="polite" className="text-xs font-medium text-slate-600">{saving?"Kaydediliyor…":preference.isLoading?"Yükleniyor…":preference.data?.optedIn?"İzin açık":"İzin kapalı"}</p>}
      </div>
      <Switch id={"whatsapp-"+kind+"-opt-in"} checked={preference.data?.optedIn===true} disabled={saving||preference.isLoading||preference.isError||!preference.data} onCheckedChange={v=>void update(v)}/>
    </div>;
}

function WhatsAppMarketingPanel({toast}:{toast:ReturnType<typeof useToast>["toast"]}){
  return <Panel title="Bildirim Tercihleri" description="WhatsApp üzerinden almak istediğiniz bildirimleri yönetin."><div className="space-y-3"><WhatsAppPreferenceRow toast={toast} kind="marketing"/><WhatsAppPreferenceRow toast={toast} kind="approval"/></div></Panel>;
}

function SettingsPanel({ toast }: { toast: ReturnType<typeof useToast>["toast"] }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordAgain, setNewPasswordAgain] = useState("");
  const [deletePassword, setDeletePassword] = useState("");

  return (
    <div className="space-y-5">
      <WhatsAppMarketingPanel toast={toast}/>
      <Panel title="Şifre Değiştir" description="Hesap güvenliğiniz için güçlü ve benzersiz bir şifre kullanın.">
        <form
          className="grid max-w-xl gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              await apiRequest("POST", "/api/b2b/change-password", { currentPassword, newPassword, newPasswordAgain });
              setCurrentPassword(""); setNewPassword(""); setNewPasswordAgain("");
              toast({ title: "Şifreniz değiştirildi" });
            } catch (error) {
              toast({ title: "Şifre değiştirilemedi", description: error instanceof Error ? error.message : "Hata oluştu", variant: "destructive" });
            }
          }}
        >
          <Field label="Mevcut şifre"><Input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required /></Field>
          <Field label="Yeni şifre"><Input type="password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required /></Field>
          <Field label="Yeni şifre tekrar"><Input type="password" minLength={8} value={newPasswordAgain} onChange={(e) => setNewPasswordAgain(e.target.value)} required /></Field>
          <div><Button type="submit"><LockKeyhole className="mr-2 h-4 w-4" /> Şifreyi Değiştir</Button></div>
        </form>
      </Panel>

      <Panel title="Hesabımı Sil" description="Bu işlem B2B hesabınızı devre dışı bırakır ve mevcut oturumunuzu kapatır.">
        <div className="max-w-xl space-y-3">
          <Field label="Onay için mevcut şifreniz"><Input type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} /></Field>
          <Button
            variant="destructive"
            disabled={!deletePassword}
            onClick={async () => {
              if (!window.confirm("B2B hesabınızı silmek istediğinize emin misiniz?")) return;
              try {
                await apiRequest("DELETE", "/api/b2b/account", { password: deletePassword });
                queryClient.clear();
                window.location.assign("/");
              } catch (error) {
                toast({ title: "Hesap silinemedi", description: error instanceof Error ? error.message : "Hata oluştu", variant: "destructive" });
              }
            }}
          >
            <Trash2 className="mr-2 h-4 w-4" /> Hesabımı Sil
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-2"><Label>{label}</Label>{children}</div>;
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-xl border border-dashed bg-slate-50 p-8 text-center text-sm text-slate-500">{text}</div>;
}

function SimpleRows({ rows }: { rows: any[] }) {
  return (
    <div className="space-y-2">
      {rows.map((row, index) => (
        <div key={row.id || index} className="grid gap-1 rounded-xl border p-4 text-sm sm:grid-cols-3">
          <div className="font-semibold">{row.order_number || row.invoice_number || row.subject || `#${row.id}`}</div>
          <div className="text-slate-500">{row.status || row.reason || "Kayıt"}</div>
          <div className="text-slate-500 sm:text-right">{row.created_at ? new Date(row.created_at).toLocaleDateString("tr-TR") : ""}</div>
        </div>
      ))}
    </div>
  );
}
