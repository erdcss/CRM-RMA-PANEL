import { PENDING_APPLICATION_COUNT_SQL } from "./business-pending-applications";

// Dashboard must count placed, non-test orders only. Payment initialization
// records are checkout drafts, not sales. Bank transfers count as placed orders
// but do not contribute to paid revenue until approved.
export const LIVE_PLACED_B2B_ORDER_SQL = `
  LOWER(TRIM(COALESCE(status, ''))) IN
    ('awaiting_bank_transfer', 'awaiting_bank_confirmation', 'paid', 'paid_stock_review', 'approved', 'confirmed', 'onaylandi')
  AND COALESCE(total_amount, 0) > 0
  AND NULLIF(TRIM(COALESCE(order_number, '')), '') IS NOT NULL
  AND COALESCE(order_number, '') NOT ILIKE 'DEMO-%'
  AND COALESCE(order_number, '') NOT ILIKE 'TEST-%'
  AND COALESCE(order_number, '') NOT ILIKE 'SAMPLE-%'
  -- CLK order numbers contain their original UTC date. Historical records
  -- with re-dated created_at values cannot be new sales.
  AND (
    COALESCE(order_number, '') !~ '^CLK-[0-9]{14}-[0-9A-Fa-f]{6}$'
    OR (
      (created_at AT TIME ZONE 'UTC')::date
      BETWEEN TO_DATE(SUBSTRING(order_number FROM 5 FOR 8), 'YYYYMMDD') - 1
          AND TO_DATE(SUBSTRING(order_number FROM 5 FOR 8), 'YYYYMMDD') + 1
    )
  )
  AND LOWER(TRIM(COALESCE(payment_status, ''))) NOT IN ('failure', 'initialize_failed')
  AND LOWER(TRIM(COALESCE(payment_status, ''))) NOT LIKE '3ds_failed%'
`;
export const LIVE_PAID_B2B_ORDER_SQL = `
  ${LIVE_PLACED_B2B_ORDER_SQL}
  AND LOWER(TRIM(COALESCE(status, ''))) IN
    ('paid', 'paid_stock_review', 'approved', 'confirmed', 'onaylandi')
`;

/** "Günlük Ciro" on the dashboard and the widget's daily sales share this query. */
export const TODAY_SALES_SQL = `
  SELECT COALESCE(SUM(total_amount), 0)::numeric AS amount
  FROM b2b_orders
  WHERE (created_at AT TIME ZONE 'Europe/Istanbul')::date =
        (NOW() AT TIME ZONE 'Europe/Istanbul')::date
    AND ${LIVE_PAID_B2B_ORDER_SQL}
    AND created_at <= NOW()
`;

export type BusinessWidgetSummary = {count:number; salesToday:number|null};
type Queryable = {query:(sql:string)=>Promise<{rows:any[]}>};

/** Totals only. A failed sales query must not hide the application count. */
export async function readBusinessWidgetSummary(db:Queryable): Promise<BusinessWidgetSummary> {
  const [pending,sales]=await Promise.all([
    db.query(PENDING_APPLICATION_COUNT_SQL),
    db.query(TODAY_SALES_SQL).catch(error=>{
      console.error("Business widget daily sales failed:",error);
      return null;
    }),
  ]);
  const amount=sales?Number(sales.rows[0]?.amount):NaN;
  return {count:Number(pending.rows[0].count),salesToday:Number.isFinite(amount)?amount:null};
}

/** Apple throttles silent pushes: applications refresh at once, sales at most every 10 minutes. */
export const SALES_PUSH_INTERVAL_MS = 10*60*1000;
export function shouldPushWidgetRefresh(
  sent:BusinessWidgetSummary, current:BusinessWidgetSummary, sinceLastPushMs:number,
) {
  if(current.count!==sent.count)return true;
  return current.salesToday!==null && current.salesToday!==sent.salesToday &&
    sinceLastPushMs>=SALES_PUSH_INTERVAL_MS;
}
