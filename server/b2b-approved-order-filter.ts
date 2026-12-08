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
