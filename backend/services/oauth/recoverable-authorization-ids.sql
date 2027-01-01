/* getRecoverableOAuthAuthorizationIds */
WITH terminal_candidates AS (
  SELECT
    flow.id,
    current_flow.status,
    flow.updated_at,
    flow.exchange_claim_id,
    CASE
      WHEN flow.provider = 'x'
        AND flow.callback_received_at <=
          CURRENT_TIMESTAMP - make_interval(secs => $4)
        THEN 'provider_code_expired'
      WHEN current_flow.status = 'exchanging' THEN 'provider_exchange_outcome_unknown'
      WHEN current_flow.exchange_attempts >= $3 THEN 'provider_exchange_failed'
      ELSE 'provider_exchange_outcome_unknown'
    END AS callback_error
  FROM oauth_authorizations flow
  JOIN view_oauth_authorization_current_records current_flow ON current_flow.id = flow.id
  JOIN UNNEST($5::uuid[], $6::uuid[]) AS candidate(id, claim_id)
    ON candidate.id = flow.id AND candidate.claim_id IS NOT DISTINCT FROM flow.exchange_claim_id
  WHERE flow.status IN ('callback_received', 'exchanging')
    AND flow.expires_at > CURRENT_TIMESTAMP
    AND NOT EXISTS (
      SELECT 1 FROM UNNEST($7::uuid[], $8::uuid[]) AS retained(id, claim_id)
      WHERE retained.id = flow.id AND retained.claim_id = flow.exchange_claim_id
    )
    AND (
      (current_flow.status = 'exchanging'
        AND current_flow.exchange_started_at < clock_timestamp() - make_interval(secs => $2))
      OR (
        current_flow.exchange_attempts >= $3
        AND (
          current_flow.status = 'callback_received'
          OR (
            current_flow.status = 'exchanging'
            AND current_flow.exchange_started_at < clock_timestamp() - make_interval(secs => $2)
          )
        )
      )
      OR (
        current_flow.provider = 'x'
        AND (
          current_flow.status = 'callback_received'
          OR (
            current_flow.status = 'exchanging'
            AND current_flow.exchange_started_at < clock_timestamp() - make_interval(secs => $2)
          )
        )
        AND current_flow.callback_received_at <=
          CURRENT_TIMESTAMP - make_interval(secs => $4)
      )
    )
  ORDER BY flow.id ASC
  LIMIT $1
),
terminalized AS (
  UPDATE oauth_authorizations
  SET rejected_at = COALESCE(rejected_at, clock_timestamp()),
      callback_error = terminal_candidates.callback_error,
      callback_code_ciphertext = NULL,
      exchange_claim_id = NULL
  FROM terminal_candidates
  WHERE oauth_authorizations.id = terminal_candidates.id
    AND oauth_authorizations.status = 'callback_received'
    AND oauth_authorizations.updated_at = terminal_candidates.updated_at
    AND oauth_authorizations.exchange_claim_id
      IS NOT DISTINCT FROM terminal_candidates.exchange_claim_id
  RETURNING oauth_authorizations.id
)
SELECT flow.id
FROM oauth_authorizations flow
JOIN view_oauth_authorization_current_records current_flow ON current_flow.id = flow.id
JOIN UNNEST($5::uuid[], $6::uuid[]) AS candidate(id, claim_id)
  ON candidate.id = flow.id AND candidate.claim_id IS NOT DISTINCT FROM flow.exchange_claim_id
WHERE flow.status IN ('callback_received', 'exchanging')
  AND flow.expires_at > CURRENT_TIMESTAMP
  AND (
    EXISTS (
      SELECT 1 FROM UNNEST($7::uuid[], $8::uuid[]) AS retained(id, claim_id)
      WHERE retained.id = flow.id AND retained.claim_id = flow.exchange_claim_id
    )
    OR (
      current_flow.status = 'callback_received' AND current_flow.exchange_attempts < $3
      AND (flow.provider <> 'x' OR flow.callback_received_at > CURRENT_TIMESTAMP - make_interval(secs => $4))
    )
  )
ORDER BY flow.id ASC
LIMIT $1
