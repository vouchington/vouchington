/* rejectExhaustedOAuthAuthorizationExchange */ UPDATE oauth_authorizations
SET rejected_at = COALESCE(rejected_at, clock_timestamp()),
    callback_error = 'provider_exchange_failed',
    callback_code_ciphertext = NULL,
    exchange_claim_id = NULL
WHERE id = $1
  AND status = 'callback_received'
  AND exchange_claim_id = $2
  AND (SELECT MAX(attempt_number) FROM oauth_authorization_exchange_attempts
    WHERE oauth_authorization_id = oauth_authorizations.id) >= $3
