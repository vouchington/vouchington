/* settleOAuthAuthorizationExchangeClaim:expireCompletion */ UPDATE oauth_authorizations
SET expired_at = COALESCE(expired_at, clock_timestamp()),
    callback_code_ciphertext = NULL, completion_token_ciphertext = NULL,
    exchange_claim_id = NULL
WHERE id = $1 AND status IN ('pending', 'callback_received', 'exchanging', 'completion_ready')
  AND expires_at <= CURRENT_TIMESTAMP
  AND exchange_claim_id IS NOT DISTINCT FROM $2
