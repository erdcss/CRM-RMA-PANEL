export const FULFILLMENT_LABELS={preparing:"Hazırlanıyor",shipped:"Sevk edildi",cancelled:"Sipariş iptal edildi"} as const;
export type FulfillmentStatus=keyof typeof FULFILLMENT_LABELS;
export function isFulfillmentStatus(value:unknown):value is FulfillmentStatus{
 return typeof value==="string"&&Object.prototype.hasOwnProperty.call(FULFILLMENT_LABELS,value);
}
export function fulfillmentStatus(order:{fulfillment_status?:unknown;status?:unknown}):FulfillmentStatus|null{
 if(isFulfillmentStatus(order.fulfillment_status))return order.fulfillment_status;
 switch(String(order.status||"").toLowerCase()){
  case "preparing":case "processing":return "preparing";
  case "shipped":case "delivered":case "completed":return "shipped";
  case "cancelled":case "canceled":return "cancelled";
  default:return null;
 }
}
export function allowedFulfillmentTransition(current:FulfillmentStatus|null,next:FulfillmentStatus){
 if(current===next)return false;
 if(current==="cancelled")return false;
 if(current==="shipped"&&next==="preparing")return false;
 return true;
}
export function customerOrderStatus<T extends {status?:unknown;fulfillment_status?:unknown}>(order:T){
 const logistics=fulfillmentStatus(order);
 return {...order,payment_order_status:order.status,status:logistics==="cancelled"?"cancelled":order.status==="cancel_requested"?"cancel_requested":isFulfillmentStatus(order.fulfillment_status)?order.fulfillment_status:order.status};
}
