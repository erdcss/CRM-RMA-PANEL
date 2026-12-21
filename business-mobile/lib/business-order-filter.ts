export type BusinessOrderFilter = "approved" | "bank_pending";
type OrderState = {status?: string | null; payment_method?: string | null; payment_status?: string | null};
const normalized = (value?: string | null) => String(value ?? "").trim().toLowerCase();
export function classifyBusinessOrder(order: OrderState): BusinessOrderFilter | null {
  const status=normalized(order.status), method=normalized(order.payment_method), payment=normalized(order.payment_status);
  if (status==="awaiting_bank_confirmation" && method==="bank_transfer" && payment==="customer_reported_paid") return "bank_pending";
  if (["approved","confirmed","paid","onaylandi"].includes(status) &&
      !["failure","initialize_failed","customer_reported_paid"].includes(payment) &&
      !payment.startsWith("3ds_failed")) return "approved";
  return null;
}
