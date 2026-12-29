/* settleOAuthAuthorizationExchangeClaim:dispose */ UPDATE oauth_authorizations
SET exchange_claim_id = NULL,
    expired_at = CASE WHEN $3 THEN COALESCE(expired_at, clock_timestamp()) ELSE expired_at END,
    rejected_at = CASE WHEN $4 OR $5 OR $6 THEN COALESCE(rejected_at, clock_timestamp()) ELSE rejected_at END,
    callback_error = CASE WHEN $4 THEN 'provider_code_expired'
      WHEN $5 THEN 'provider_exchange_failed'
      WHEN $6 THEN 'provider_exchange_outcome_unknown' ELSE callback_error END,
    callback_code_ciphertext = CASE WHEN $3 OR $4 OR $5 OR $6 THEN NULL ELSE callback_code_ciphertext END,
    completion_token_ciphertext = CASE WHEN $3 THEN NULL ELSE completion_token_ciphertext END
WHERE id = $1 AND exchange_claim_id = $2 AND status = 'callback_received'
