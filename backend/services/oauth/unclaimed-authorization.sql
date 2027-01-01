/* claimOAuthAuthorizationExchange:unclaimed */ SELECT status FROM view_oauth_authorization_current_records WHERE id = $1
