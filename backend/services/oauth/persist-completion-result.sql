/* persistCompletionResult */ UPDATE oauth_authorizations
SET result_kind = $2,
    result_user_id = $3,
    result_device_id = $4,
    result_session_id = $5,
    login_attempt_id = $6,
    completion_token_ciphertext = NULL,
    completed_at = CURRENT_TIMESTAMP
WHERE id = $1 AND status = 'completion_ready'
