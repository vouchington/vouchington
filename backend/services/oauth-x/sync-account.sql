/* getXSyncAccount */ SELECT
  id,
  user_id AS "userId",
  access_token_ciphertext AS "accessTokenCiphertext",
  refresh_token_ciphertext AS "refreshTokenCiphertext",
  access_token_expires_at AS "accessTokenExpiresAt",
  access_token_expires_at::text AS "accessTokenExpiresAtText"
FROM x_accounts
WHERE x_user_id = $1 AND access_token_ciphertext IS NOT NULL
