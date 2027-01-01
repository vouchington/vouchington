/* receiveOAuthAuthorizationCallback:accept */ UPDATE oauth_authorizations
SET rejected_at = COALESCE(rejected_at, clock_timestamp()),
    callback_error = $2,
    callback_error_hash = $3,
    completion_token_hash = $4,
    completion_token_ciphertext = $5,
    callback_received_at = CURRENT_TIMESTAMP
WHERE id = $1 AND status = 'pending' AND expires_at > $6 RETURNING expires_at
