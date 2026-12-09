import {useState,type ReactNode} from "react";
import * as Popover from "@radix-ui/react-popover";
import {ChevronDown} from "lucide-react";
export function DukkanInvoiceActionMenu({compact,children}:{compact:boolean;children:ReactNode}){
 const [open,setOpen]=useState(false);
 if(!compact)return <div className="flex flex-wrap gap-2">{children}</div>;
 return <Popover.Root open={open} onOpenChange={setOpen}><Popover.Trigger asChild><button type="button" className="inline-flex items-center gap-2 rounded-xl bg-[#122a51] px-3 py-2 text-xs font-bold text-white hover:bg-[#235780]">İşlem Yap <ChevronDown size={15} className={"transition-transform "+(open?"rotate-180":"")}/></button></Popover.Trigger>
 <Popover.Portal><Popover.Content align="end" sideOffset={7} collisionPadding={12} className="z-[105] w-60 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 motion-reduce:animate-none">
 <div className="flex max-h-[60vh] flex-col gap-1 overflow-y-auto [&>button]:w-full [&>button]:justify-start [&>button]:text-left" onClick={e=>{if((e.target as HTMLElement).closest("button"))setOpen(false);}}>{children}</div>
 </Popover.Content></Popover.Portal></Popover.Root>;
}
