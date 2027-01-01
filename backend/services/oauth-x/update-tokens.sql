/* updateXTokens */ UPDATE x_accounts
SET access_token_ciphertext = $1, refresh_token_ciphertext = $2, access_token_expires_at = $3
WHERE x_user_id = $4 AND user_id = $5
  AND EXISTS (SELECT 1 FROM users WHERE id = $5::uuid AND deleted_at IS NULL)
  AND access_token_ciphertext IS NOT DISTINCT FROM $6::text
  AND refresh_token_ciphertext IS NOT DISTINCT FROM $7::text
  AND access_token_expires_at::text IS NOT DISTINCT FROM $8::text
