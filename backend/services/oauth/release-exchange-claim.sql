/* releaseOAuthAuthorizationExchangeClaim */ UPDATE oauth_authorizations
SET exchange_claim_id = NULL
WHERE id = $1
  AND status = 'callback_received'
  AND exchange_claim_id = $2
