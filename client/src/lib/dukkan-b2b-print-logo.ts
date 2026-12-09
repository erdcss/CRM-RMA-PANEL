// Resolve the same published brand asset as the B2B storefront.
// Rasterize locally to keep PDF generation independent of image CORS.
export async function loadB2BPrintLogo():Promise<HTMLCanvasElement|null>{
 const ctl=new AbortController();
 const timeout=window.setTimeout(()=>ctl.abort(),8000);
 try{
  let current="";
  try{
   const r=await fetch("/api/public/branding",{credentials:"include",cache:"no-store",signal:ctl.signal});
   if(r.ok){const b=await r.json();if(typeof b.b2b_logo==="string")current=b.b2b_logo;}
  }catch{if(ctl.signal.aborted)return null;}
  for(const src of [...new Set([current,"/api/public/branding-asset/b2b_logo","/api/public/branding-asset/b2b_mobile_logo"].filter(Boolean))]){
   try{
    const url=new URL(src,window.location.origin);
    if(url.origin!==window.location.origin)continue;
    const r=await fetch(url.toString(),{credentials:"include",signal:ctl.signal});
    if(!r.ok||!r.headers.get("content-type")?.startsWith("image/"))continue;
    const objectUrl=URL.createObjectURL(await r.blob());
    try{
     const img=new Image();img.src=objectUrl;await img.decode();
     if(!img.naturalWidth||!img.naturalHeight)continue;
     const scale=Math.min(1,1200/img.naturalWidth,1200/img.naturalHeight);
     const canvas=document.createElement("canvas");
     canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
     canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
     const c=canvas.getContext("2d");if(!c)continue;
     c.drawImage(img,0,0,canvas.width,canvas.height);
     // A white logo on a transparent background is unreadable on a white page.
     const pixels=c.getImageData(0,0,canvas.width,canvas.height);let visible=0,light=0,transparent=0;
     for(let i=0;i<pixels.data.length;i+=4){if(pixels.data[i+3]<32){transparent++;continue;}visible++;if(Math.min(pixels.data[i],pixels.data[i+1],pixels.data[i+2])>230)light++;}
     if(!visible)continue;
     if(transparent>canvas.width*canvas.height*.1&&light/visible>.85){
      for(let i=0;i<pixels.data.length;i+=4)pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=0;
      c.putImageData(pixels,0,0);
     }
     return canvas;
    }finally{URL.revokeObjectURL(objectUrl);}
   }catch{if(ctl.signal.aborted)return null;}
  }
  return null;
 }finally{window.clearTimeout(timeout);}
}

export function isCaliskanGroup(storeName:string){return String(storeName||"").normalize("NFKC").trim().toLocaleLowerCase("tr-TR")==="çalışkan group";}
