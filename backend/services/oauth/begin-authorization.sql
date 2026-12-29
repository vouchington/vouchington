/* beginOAuthAuthorization */ INSERT INTO oauth_authorizations (
  id,
  provider,
  purpose,
  callback_mode,
  initiating_user_id,
  initiating_device_id,
  initiating_session_id,
  redirect_uri,
  state_hash,
  pkce_verifier_ciphertext,
  completion_proof_challenge,
  expires_at
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
