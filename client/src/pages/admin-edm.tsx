import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Receipt, Plug } from "lucide-react";

type Status = { configured: boolean; mode: "test"; sendingEnabled: false };
type Result = { connected: boolean; mode: "test"; counter: number | null; counterError?: string; checkedAt: string };
async function request<T>(url: string, method = "GET"): Promise<T> {
  const response = await fetch(url, { method, credentials: "same-origin", cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "İşlem başarısız.");
  return result as T;
}
export default function AdminEdm() {
  const status = useQuery({ queryKey: ["/api/admin/edm/status"], queryFn: () => request<Status>("/api/admin/edm/status"), retry: false });
  const [result, setResult] = useState<Result | null>(null);
  const test = useMutation({ mutationFn: () => request<Result>("/api/admin/edm/test", "POST"), onMutate: () => setResult(null), onSuccess: setResult });
  return <main className="h-full overflow-y-auto p-4 md:p-6 space-y-5">
    <div className="flex items-center gap-3"><Receipt className="h-7 w-7"/><div><h1 className="text-2xl font-bold">EDM e-Belge Merkezi</h1><p className="text-sm text-muted-foreground">Elektronik fatura entegrasyonu · Test ortamı</p></div></div>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Plug className="h-5 w-5"/>Bağlantı ayarları</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2"><Badge variant="outline">TEST</Badge><Badge variant="secondary">{status.isLoading ? "Kontrol ediliyor" : status.isError ? "Durum alınamadı" : status.data?.configured ? "Bilgiler tanımlı" : "Bilgiler eksik"}</Badge><Badge variant="outline">Fatura gönderimi kapalı</Badge></div>
      <p className="text-sm text-muted-foreground">EDM test kullanıcı adı ve şifresi Railway sunucu değişkenleri üzerinden tanımlanır. Bu ekrana veya kaynak koda şifre yazılmaz.</p>
      <div className="flex flex-wrap gap-2"><Button onClick={() => test.mutate()} disabled={!status.data?.configured || test.isPending}>{test.isPending ? "Bağlanıyor..." : "Bağlantıyı test et"}</Button><Button variant="outline" onClick={() => { setResult(null); test.reset(); void status.refetch(); }}>Durumu yenile</Button></div>
      {status.isError && <p role="alert" className="text-sm text-destructive">EDM yapılandırması okunamadı.</p>}
      {test.isError && <p role="alert" className="text-sm text-destructive">{test.error.message}</p>}
      {result && <div role="status" className="rounded-lg border p-3 space-y-1"><p className="font-medium">Test bağlantısı başarılı</p><p>Kalan kontör: {result.counter === null ? "Sorgulanamadı" : result.counter}</p>{result.counterError && <p className="text-sm text-destructive">{result.counterError}</p>}<p className="text-xs text-muted-foreground">{new Date(result.checkedAt).toLocaleString("tr-TR")}</p></div>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Planlanan e-belge işlemleri</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {["Gelen faturalar","Giden faturalar","E-Arşiv","İade faturaları","E-İrsaliye","Belge durumları"].map(label => <div key={label} className="rounded-lg border p-4"><p className="font-medium">{label}</p><p className="text-xs text-muted-foreground mt-1">Henüz etkin değil</p></div>)}
    </CardContent></Card>
  </main>;
}
