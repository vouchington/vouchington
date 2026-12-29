/* receiveOAuthAuthorizationCallback:accept */ UPDATE oauth_authorizations
SET callback_code_ciphertext = $2,
    callback_code_hash = $3,
    completion_token_hash = $4,
    completion_token_ciphertext = $5,
    callback_received_at = CURRENT_TIMESTAMP
WHERE id = $1 AND status = 'pending' AND expires_at > $6 RETURNING expires_at
