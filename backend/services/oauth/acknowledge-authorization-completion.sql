/* acknowledgeOAuthAuthorizationCompletion */ UPDATE oauth_authorizations
SET completion_token_hash = NULL
WHERE id = $1 AND status = 'completed' AND completion_token_hash = $2
RETURNING expires_at
