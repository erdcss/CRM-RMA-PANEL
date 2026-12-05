import {useEffect,useRef,useState} from "react";
import {AlertDialog,AlertDialogContent,AlertDialogTitle,AlertDialogDescription,AlertDialogCancel,AlertDialogAction} from "@/components/ui/alert-dialog";
import {ShieldAlert} from "lucide-react";
export function useCaliskanConfirm(){
  const resolver=useRef<((answer:boolean)=>void)|null>(null);
  const [dialog,setDialog]=useState<{title:string;description:string;action:string}|null>(null);
  function close(answer:boolean){const cb=resolver.current;resolver.current=null;setDialog(null);cb?.(answer);}
  useEffect(()=>()=>{const cb=resolver.current;resolver.current=null;cb?.(false);},[]);
  function confirm(description:string,title="İşlemi onayla",action="Onayla"):Promise<boolean>{
    if(resolver.current)return Promise.resolve(false);
    return new Promise(resolve=>{resolver.current=resolve;setDialog({title,description,action});});
  }
  const confirmation=<AlertDialog open={!!dialog} onOpenChange={open=>{if(!open)close(false);}}>
    <AlertDialogContent className="left-1/2 right-auto w-[calc(100%-2rem)] max-w-md -translate-x-1/2 overflow-hidden rounded-2xl border border-zinc-700 bg-[#171717] p-0 text-white shadow-2xl">
      <div className="h-1.5 bg-[#ffce00]"/>
      <div className="space-y-4 p-5 pt-1"><div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#ffce00] text-black"><ShieldAlert className="h-5 w-5"/></span><div><p className="text-[10px] font-bold tracking-widest text-[#ffce00]">ÇALIŞKAN B2B</p><AlertDialogTitle className="mt-1 text-lg text-white">{dialog?.title}</AlertDialogTitle></div></div>
      <AlertDialogDescription className="leading-relaxed text-zinc-300">{dialog?.description}</AlertDialogDescription>
      <div className="flex justify-end gap-2"><AlertDialogCancel className="mt-0 border-zinc-600 bg-zinc-800 text-white hover:bg-zinc-700 hover:text-white" onClick={()=>close(false)}>Vazgeç</AlertDialogCancel><AlertDialogAction className="bg-[#ffce00] font-bold text-black hover:bg-yellow-400" onClick={()=>close(true)}>{dialog?.action}</AlertDialogAction></div></div>
    </AlertDialogContent>
  </AlertDialog>;
  return {confirm,confirmation};
}
