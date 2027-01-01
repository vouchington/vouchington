/* validateOAuthAuthorizationExchangeClaim */ SELECT id
FROM view_oauth_authorization_current_records
WHERE id = $1 AND status = 'exchanging' AND exchange_claim_id = $2
  AND expires_at > clock_timestamp()
  AND exchange_started_at >= clock_timestamp() - make_interval(secs => $3)
  AND (provider <> 'x' OR callback_received_at > clock_timestamp() - make_interval(secs => $4))
