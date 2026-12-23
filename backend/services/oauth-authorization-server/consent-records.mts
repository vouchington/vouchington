import type { AuthorizationRequestRow } from './consent-types.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { OAuthProtocolError, buildAuthorizationResponseUrl } from '@vouchington/oauth-server'
import { getOAuthIssuer } from './resources.mts'

export async function recordDenial(
  request: AuthorizationRequestRow,
  query: TransactionQuery,
): Promise<{ redirect_uri: string }> {
  await updateAuthorizationRequestDecision(request.id, true, query)
  await insertConsentDecision(request, 'deny', null, query)
  return {
    redirect_uri: buildAuthorizationResponseUrl(
      request.redirect_uri,
      { error: 'access_denied', state: request.client_state },
      getOAuthIssuer(),
    ),
  }
}
export async function updateAuthorizationRequestDecision(
  requestId: string,
  denied: boolean,
  query: TransactionQuery,
): Promise<void> {
  const { rowCount } = await query(
    `/* updateAuthorizationRequestDecision */ UPDATE oauth_authorization_requests
     SET approved_at = CASE WHEN NOT $2::boolean THEN CURRENT_TIMESTAMP END,
         denied_at = CASE WHEN $2::boolean THEN CURRENT_TIMESTAMP END
     WHERE id = $1
       AND approved_at IS NULL
       AND denied_at IS NULL
       AND expires_at > CURRENT_TIMESTAMP`,
    [requestId, denied],
  )
  if (rowCount === 0)
    throw new OAuthProtocolError('access_denied', 'authorization request is unavailable', 403)
}

export async function insertConsentDecision(
  request: AuthorizationRequestRow,
  decision: 'approve' | 'deny',
  grantId: string | null,
  query: TransactionQuery,
): Promise<void> {
  await query(
    `/* insertConsentDecision */ INSERT INTO oauth_authorization_server_events (
       event_type, authorization_request_id, user_id, client_id, grant_id, resource, scopes
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::api_scopes[])`,
    [
      decision === 'approve' ? 'consent_approved' : 'consent_denied',
      request.id,
      request.user_id,
      request.client_id,
      grantId,
      request.resource,
      request.scopes,
    ],
  )
}
