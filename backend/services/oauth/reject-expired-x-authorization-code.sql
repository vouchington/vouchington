/* rejectExpiredXAuthorizationCode */ UPDATE oauth_authorizations
SET rejected_at = COALESCE(rejected_at, clock_timestamp()),
    callback_error = 'provider_code_expired',
    callback_code_ciphertext = NULL,
    exchange_claim_id = NULL
WHERE id = $1
  AND provider = 'x'
  AND status = 'callback_received'
  AND (exchange_claim_id IS NULL OR EXISTS (
    SELECT 1 FROM oauth_authorization_exchange_attempts attempt
    WHERE attempt.oauth_authorization_id = oauth_authorizations.id
      AND attempt.exchange_claim_id = oauth_authorizations.exchange_claim_id
      AND attempt.started_at < clock_timestamp() - make_interval(secs => $3)
  ))
  AND callback_received_at <=
    CURRENT_TIMESTAMP - make_interval(secs => $2)
