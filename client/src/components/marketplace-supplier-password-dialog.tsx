import { useState } from "react";
import { Copy, KeyRound, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Props={supplier:{id:number;company_name?:string};onClose:()=>void};

/** Asks first, then shows the new password once. The server never returns it again. */
export function MarketplaceSupplierPasswordDialog({supplier,onClose}:Props){
  const [result,setResult]=useState<{email:string;password:string}|null>(null);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState("");
  const [copied,setCopied]=useState(false);
  const name=supplier.company_name||"Tedarikçi";

  async function reset(){
    if(working)return;
    setWorking(true);setError("");
    try{
      const response=await fetch("/api/admin/marketplace/suppliers/"+supplier.id+"/reset-password",{method:"POST",credentials:"include"});
      const data=await response.json().catch(()=>null) as {email?:string;password?:string;error?:string}|null;
      if(!response.ok||!data?.email||!data.password)throw new Error(data?.error||"Şifre yenilenemedi. Tekrar deneyin.");
      setResult({email:data.email,password:data.password});
    }catch(cause){setError(cause instanceof Error?cause.message:"Şifre yenilenemedi.");}
    finally{setWorking(false);}
  }
  async function copy(){
    if(!result)return;
    try{
      await navigator.clipboard.writeText("Çalışkan Business giriş bilgileri\nE-posta: "+result.email+"\nŞifre: "+result.password);
      setCopied(true);
    }catch{setError("Otomatik kopyalanamadı. Bilgileri bu pencereden elle kopyalayın.");}
  }
  // Clicking outside must not lose a password that is shown only once.
  const keepOpen=(event:Event)=>{if(result||working)event.preventDefault();};
  return <Dialog open onOpenChange={open=>{if(!open&&!working)onClose();}}>
    <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl p-5 sm:p-6" onInteractOutside={keepOpen}>
      <DialogHeader>
        <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-950"><KeyRound className="h-5 w-5"/></div>
        <DialogTitle className="text-lg font-extrabold">{result?"Yeni şifre hazır":name+" için yeni şifre oluşturulsun mu?"}</DialogTitle>
        <DialogDescription className="leading-6">{result
          ?"Bu şifre yalnızca şimdi gösterilir. Kapatmadan önce kopyalayın."
          :"Eski şifre hemen geçersiz olur. Yeni şifreyi tedarikçiye siz iletirsiniz. Açık oturumlar kapanmaz."}</DialogDescription>
      </DialogHeader>
      {result?<div className="space-y-3 rounded-xl border bg-muted/40 p-4 text-sm">
        <div><p className="text-xs text-muted-foreground">E-posta</p><p className="select-all break-all font-semibold">{result.email}</p></div>
        <div><p className="text-xs text-muted-foreground">Yeni şifre</p><code className="select-all break-all text-base font-bold">{result.password}</code></div>
      </div>:null}
      {error?<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>:null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={working} onClick={onClose}>{result?"Kapat":"Vazgeç"}</Button>
        {result
          ?<Button type="button" onClick={()=>void copy()}><Copy className="mr-2 h-4 w-4"/>{copied?"Kopyalandı":"Bilgileri Kopyala"}</Button>
          :<Button type="button" disabled={working} onClick={()=>void reset()}>{working?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<KeyRound className="mr-2 h-4 w-4"/>}{working?"Oluşturuluyor…":"Yeni Şifre Oluştur"}</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}
