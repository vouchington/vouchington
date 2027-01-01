/* supersedeWebAuthentication */ UPDATE oauth_authorizations
SET rejected_at = COALESCE(rejected_at, clock_timestamp()),
    callback_error = 'authorization_superseded',
    callback_code_ciphertext = NULL,
    completion_token_hash = NULL,
    completion_token_ciphertext = NULL,
    exchange_claim_id = NULL
WHERE callback_mode = 'web'
  AND purpose = 'authenticate'
  AND initiating_device_id = $1
  AND initiating_session_id = $2
  AND status IN ('pending', 'callback_received', 'exchanging', 'completion_ready')
