// Keep lifecycle derivation in the canonical view. Resolve it once per matching base row.
export const exchangeHistoryJoin = `CROSS JOIN LATERAL (
  SELECT status, exchange_started_at, exchange_attempts
  FROM view_oauth_authorization_current_records
  WHERE id = flow.id
  LIMIT 1
) exchange_history`
