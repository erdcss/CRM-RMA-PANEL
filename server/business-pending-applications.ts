// Match the existing Business applications screen exactly, including the
// isolated Apple review company exclusion. No customer data is returned.
export const PENDING_APPLICATION_COUNT_SQL = `
  SELECT COUNT(*)::int AS count FROM users
  WHERE role = 'b2b_customer' AND application_status = 'pending'
    AND company_name IS DISTINCT FROM 'Çalışkan B2B - Apple İnceleme'
`;
