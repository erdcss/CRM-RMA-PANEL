import { useState } from "react"
import { Package } from "lucide-react"
import { useLocation } from "wouter"
import { useToast } from "@/hooks/use-toast"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

function ProductThumbnail({src}:{src:string|null}) {
  const [failed,setFailed]=useState(false)
  return <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white" aria-hidden="true">
    {src&&!failed?<img src={src} alt="" className="h-full w-full object-contain p-1" onError={()=>setFailed(true)}/>:<Package className="h-6 w-6 text-slate-400"/>}
  </div>
}

export function Toaster() {
  const { toasts } = useToast()
  const [location] = useLocation()
  const isCategory = location.startsWith("/kategori/")

  return (
    <ToastProvider duration={3000}>
      {toasts.map(function ({ id, title, description, action, productImage, ...props }) {
        return (
          <Toast key={id} {...props}>
            {productImage!==undefined&&<ProductThumbnail key={productImage||"placeholder"} src={productImage}/>}
            <div className="grid min-w-0 flex-1 gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport className={isCategory ? "!bottom-auto !top-[max(1rem,env(safe-area-inset-top))]" : undefined} />
    </ToastProvider>
  )
}
