/* getRetainedUnarmedOAuthExchangeClaims */ SELECT id, exchange_claim_id
FROM view_oauth_authorization_current_records
WHERE id = ANY($1::uuid[]) AND status = 'exchanging'
  AND exchange_started_at < clock_timestamp() - make_interval(secs => $2)
  AND expires_at > CURRENT_TIMESTAMP
