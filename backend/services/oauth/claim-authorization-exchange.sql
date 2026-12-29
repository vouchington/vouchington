/* claimOAuthAuthorizationExchange */ WITH candidate AS (
  SELECT id, exchange_claim_id, updated_at
  FROM view_oauth_authorization_current_records
  WHERE id = $1 AND expires_at > clock_timestamp() AND exchange_attempts < $3
    AND (provider <> 'x' OR callback_received_at > clock_timestamp() - make_interval(secs => $4))
    AND status = 'callback_received'
)
UPDATE oauth_authorizations flow
SET exchange_claim_id = $2,
    exchange_started_at = COALESCE(flow.exchange_started_at, clock_timestamp())
FROM candidate
WHERE flow.id = candidate.id AND flow.status = 'callback_received'
  AND flow.updated_at = candidate.updated_at
  AND flow.exchange_claim_id IS NOT DISTINCT FROM candidate.exchange_claim_id
RETURNING flow.id, flow.provider, flow.purpose, flow.initiating_user_id,
  flow.initiating_device_id, flow.initiating_session_id, flow.redirect_uri,
  flow.callback_code_ciphertext, flow.pkce_verifier_ciphertext, flow.exchange_claim_id
