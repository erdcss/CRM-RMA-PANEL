/**
 * The web admin's "Son Onaylanan Siparişler" and its "bugün" badge must
 * use exactly the same predicate as the Çalışkan Business mobile dashboard.
 *
 * Payment initialization, self-reported bank transfers, failed transactions,
 * cancellations and unapproved checkout drafts are not confirmed orders.
 * No email/customer heuristics: real approval is established by order state.
 */
export const APPROVED_B2B_ORDER_SQL = `
  LOWER(TRIM(COALESCE(status,''))) IN ('approved','confirmed','paid','onaylandi')
  AND LOWER(TRIM(COALESCE(payment_status,''))) NOT IN ('failure','initialize_failed')
  AND LOWER(TRIM(COALESCE(payment_status,''))) NOT LIKE '3ds_failed%'
`;

// Order management must not expose abandoned checkout attempts. A reported
// transfer remains visible for manual verification, but is not a paid order.
export const ADMIN_PAID_B2B_ORDER_SQL = `
  LOWER(TRIM(COALESCE(status,''))) <> 'payment_failed'
  AND (
    (LOWER(TRIM(COALESCE(payment_method,''))) = 'card'
      AND LOWER(TRIM(COALESCE(payment_status,''))) = 'success')
    OR
    (LOWER(TRIM(COALESCE(payment_method,''))) = 'bank_transfer'
      AND LOWER(TRIM(COALESCE(payment_status,''))) = 'bank_confirmed')
  )
`;

export const ADMIN_BANK_REVIEW_B2B_ORDER_SQL = `
  LOWER(TRIM(COALESCE(payment_method,''))) = 'bank_transfer'
  AND LOWER(TRIM(COALESCE(status,''))) = 'awaiting_bank_confirmation'
  AND LOWER(TRIM(COALESCE(payment_status,''))) = 'customer_reported_paid'
`;

export const ADMIN_MANAGEABLE_B2B_ORDER_SQL = `
  (${ADMIN_PAID_B2B_ORDER_SQL}) OR (${ADMIN_BANK_REVIEW_B2B_ORDER_SQL})
`;

// Order creation date, not approval timestamp: the dashboard lists orders
// placed on the current Istanbul calendar day and already approved.
export const ISTANBUL_TODAY_B2B_ORDER_SQL = `
  (created_at AT TIME ZONE 'Europe/Istanbul')::date =
    (NOW() AT TIME ZONE 'Europe/Istanbul')::date
  AND created_at <= NOW()
`;

// Used with an approved order subquery aliased o. Billing is the customer's
// saved address, whereas pickup shipping_address is the shop's address.
export const DASHBOARD_ORDER_CUSTOMER_FIELDS_SQL = `
  COALESCE(NULLIF(BTRIM(o.billing_details->>'companyName'),''), NULLIF(BTRIM(u.company_name),'')) AS company_name,
  COALESCE(NULLIF(BTRIM(o.billing_details->>'city'),''),
    CASE WHEN COALESCE(o.shipping_method,o.shipping_address->>'method','') <> 'pickup'
      THEN NULLIF(BTRIM(o.shipping_address->>'city'),'') END,
    NULLIF(BTRIM(a.city),'')) AS city,
  COALESCE(NULLIF(BTRIM(o.billing_details->>'district'),''),
    CASE WHEN COALESCE(o.shipping_method,o.shipping_address->>'method','') <> 'pickup'
      THEN NULLIF(BTRIM(o.shipping_address->>'district'),'') END,
    NULLIF(BTRIM(a.district),'')) AS district
`;
export const DASHBOARD_ORDER_CUSTOMER_JOINS_SQL = `
  LEFT JOIN users u ON u.id = o.user_id
  LEFT JOIN LATERAL (
    SELECT city, district FROM b2b_addresses
    WHERE user_id = o.user_id
    ORDER BY is_default DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
    LIMIT 1
  ) a ON TRUE
`;

/** Boxes already dispatched for a b2b_orders row; for use inside a SELECT on that table. */
export const SHIPPED_BOXES_SQL="(SELECT COALESCE(SUM((l->>'quantity')::int),0)::int FROM b2b_order_shipments s CROSS JOIN LATERAL jsonb_array_elements(s.lines) l WHERE s.order_id=b2b_orders.id::text AND s.voided_at IS NULL) AS shipped_boxes";
