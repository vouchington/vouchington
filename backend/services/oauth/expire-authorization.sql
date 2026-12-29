/* expireOAuthAuthorization */ UPDATE oauth_authorizations
SET expired_at = CASE WHEN rejected_at IS NULL THEN COALESCE(expired_at, clock_timestamp()) ELSE expired_at END,
    callback_code_ciphertext = NULL,
    completion_token_ciphertext = NULL,
    exchange_claim_id = NULL
WHERE id = $1
  AND expires_at <= CURRENT_TIMESTAMP
  AND status IN ('pending', 'callback_received', 'exchanging', 'completion_ready')
