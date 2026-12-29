// Partial shipment arithmetic shared by the API and the admin screens.
// A line is identified by its position in the order's immutable item snapshot;
// quantities are in the unit the customer ordered (koli).
export type ShipmentLine={line:number;name:string;sku?:string|null;quantity:number};
export type Shipment={id:string;shipment_no:number;lines:ShipmentLine[];note?:string|null;created_at:string};
export type ShipmentProgressLine={line:number;name:string;sku:string;unitsPerBox:number;ordered:number;shipped:number;remaining:number};
const count=(value:unknown)=>{const n=Number(value);return Number.isSafeInteger(n)&&n>0?n:0;};
export function orderedBoxes(items:unknown){
 return Array.isArray(items)?items.reduce((sum:number,item:any)=>sum+count(item?.quantity),0):0;
}
export function shipmentProgress(items:unknown,shipments:Array<{lines:ShipmentLine[]}>,complete=false):ShipmentProgressLine[]{
 const sent=new Map<number,number>();
 for(const shipment of shipments)for(const l of Array.isArray(shipment.lines)?shipment.lines:[])sent.set(Number(l.line),(sent.get(Number(l.line))||0)+count(l.quantity));
 return (Array.isArray(items)?items:[]).map((item:any,line:number)=>{
  const ordered=count(item?.quantity),shipped=complete?ordered:Math.min(ordered,sent.get(line)||0);
  return {line,name:String(item?.name||"Ürün"),sku:String(item?.sku||""),unitsPerBox:count(item?.unitsPerBox),ordered,shipped,remaining:ordered-shipped};
 });
}
/** Validates a requested shipment against what is still waiting. Returns an error text or the clean lines. */
export function checkShipment(progress:ShipmentProgressLine[],input:unknown):{error:string}|{lines:ShipmentLine[];completes:boolean}{
 if(!Array.isArray(input)||!input.length||input.length>500)return {error:"Sevk edilecek ürünleri seçin."};
 const lines:ShipmentLine[]=[],seen=new Set<number>();
 for(const raw of input){
  const line=raw?.line,quantity=raw?.quantity,target=progress.find(p=>p.line===line);
  if(!target||seen.has(line))return {error:"Sevk edilecek ürün siparişte bulunamadı."};
  if(!Number.isSafeInteger(quantity)||quantity<1)return {error:target.name+" için geçerli bir koli miktarı girin."};
  if(quantity>target.remaining)return {error:target.name+" için en fazla "+target.remaining+" koli sevk edilebilir."};
  seen.add(line);lines.push({line,name:target.name,sku:target.sku||null,quantity});
 }
 const left=progress.reduce((sum,p)=>sum+p.remaining,0)-lines.reduce((sum,l)=>sum+l.quantity,0);
 return {lines,completes:left===0};
}
