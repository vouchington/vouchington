/* withLockedOAuthAuthorization:lock */ SELECT id FROM oauth_authorizations WHERE id = $1
-- lock-reason: prevents: two exchanges issuing downstream tokens for one flow; writer: OAuth authorization exchange.
FOR UPDATE NOWAIT
