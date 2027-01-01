/* receiveOAuthAuthorizationCallback:find */ SELECT id
FROM oauth_authorizations WHERE state_hash = $1 AND provider = $2
