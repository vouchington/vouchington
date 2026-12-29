/* settleOAuthAuthorizationExchangeClaim:history */ SELECT status, exchange_claim_id, exchange_attempts,
  expires_at <= CURRENT_TIMESTAMP AS authorization_expired,
  provider = 'x' AND callback_received_at <= CURRENT_TIMESTAMP - make_interval(secs => $2)
    AS provider_code_expired
FROM view_oauth_authorization_current_records WHERE id = $1
