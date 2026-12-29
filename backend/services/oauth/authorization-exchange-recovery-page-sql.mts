/**
 * Keep the terminal OR on the same ID-keyed row here and in the recovery write.
 * Splitting the provider checks across aliases made PostgreSQL probe attempt history twice.
 */
export const recoverableOAuthAuthorizationPageSql = `/* getRecoverableOAuthAuthorizationIds:page */
     WITH terminal_candidates AS (
       SELECT flow.id
       FROM oauth_authorizations flow
       JOIN view_oauth_authorization_current_records current_flow ON current_flow.id = flow.id
       WHERE flow.status IN ('callback_received', 'exchanging')
         AND flow.expires_at > CURRENT_TIMESTAMP
         AND ($5::uuid[] IS NULL OR flow.id = ANY($5::uuid[]))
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
     ), retry_candidates AS (
     SELECT flow.id
     FROM oauth_authorizations flow
     JOIN view_oauth_authorization_current_records current_flow ON current_flow.id = flow.id
     WHERE flow.status IN ('callback_received', 'exchanging')
       AND flow.expires_at > CURRENT_TIMESTAMP
       AND ($5::uuid[] IS NULL OR flow.id = ANY($5::uuid[]))
       AND current_flow.exchange_attempts < $3
       AND (
         flow.provider <> 'x'
         OR flow.callback_received_at >
           CURRENT_TIMESTAMP - make_interval(secs => $4)
       )
       AND current_flow.status = 'callback_received'
     ORDER BY flow.id ASC
     LIMIT $1
     ), candidate_ids AS (
       SELECT id FROM terminal_candidates UNION SELECT id FROM retry_candidates
     )
     SELECT flow.id, flow.exchange_claim_id
     FROM oauth_authorizations flow
     JOIN candidate_ids ON candidate_ids.id = flow.id
     ORDER BY flow.id ASC`
