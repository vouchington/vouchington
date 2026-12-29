/* deleteExpiredOAuthAuthorizationBatch */ DELETE FROM oauth_authorizations
WHERE id IN (
  SELECT id
  FROM oauth_authorizations
  WHERE expires_at <= CURRENT_TIMESTAMP
    AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
  ORDER BY expires_at ASC, id ASC
  LIMIT $1
)
