import { assertOAuthMfaTimestamp, recordOAuthGrantConsent } from './grant-consent.mts'
import type { AuthorizationRequestRow } from './consent-types.mts'
import {
  insertConsentDecision,
  recordDenial,
  updateAuthorizationRequestDecision,
} from './consent-records.mts'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { hashToken } from '@modules/token-secrets'
import { hasEveryScope } from '@modules/scopes'
import { v7 as uuidv7 } from 'uuid'
import { AUTHORIZATION_CODE_TTL_MS, OAUTH_SECRET_PURPOSES } from './constants.mts'
import {
  OAuthProtocolError,
  buildAuthorizationResponseUrl,
  generateOpaqueToken,
  matchesRegisteredRedirectUri,
} from '@vouchington/oauth-server'
import { getOAuthIssuer, findOAuthProtectedResource } from './resources.mts'
import {
  assertOAuthClientMayAuthorizeResource,
  mayUserAuthorizeOAuthResource,
} from './resource-authorization.mts'
import {
  withRecentAuthentication,
  type ReAuthenticationClaim,
  type RecentAuthentication,
} from '@services/mfa/recent-authentication'

/**
 * Grants the app access. Spends the claim's proof in the transaction that writes the grant, so a
 * session alone cannot connect an app.
 */
export async function approveOAuthAuthorizationRequest(
  claim: ReAuthenticationClaim,
  requestId: string,
  browserBindingHash: string,
  mfaVerifiedAt?: number,
): Promise<{ redirect_uri: string }> {
  assertOAuthMfaTimestamp(mfaVerifiedAt)
  return withRecentAuthentication(claim, async authentication => {
    const { query, userId } = authentication
    const request = await readAvailableRequest(userId, requestId, browserBindingHash, query)
    assertOAuthClientMayAuthorizeResource(request, request.resource)
    const audience = findOAuthProtectedResource(request.resource)?.audience ?? ''
    const denied =
      (['admin', 'legal'].includes(audience) && mfaVerifiedAt === undefined) ||
      !(await mayUserAuthorizeOAuthResource(request.user_id, request.resource, query))
    if (denied) return recordDenial(request, query)
    await updateAuthorizationRequestDecision(request.id, false, query)
    const rawCode = await approveAuthorizationRequest(authentication, request, mfaVerifiedAt)
    return {
      redirect_uri: buildAuthorizationResponseUrl(
        request.redirect_uri,
        { code: rawCode, state: request.client_state },
        getOAuthIssuer(),
      ),
    }
  })
}

/** Refusing an app grants nothing, so it needs no proof. */
export async function denyOAuthAuthorizationRequest(
  userId: string,
  requestId: string,
  browserBindingHash: string,
): Promise<{ redirect_uri: string }> {
  await using query = await beginTransaction()
  const request = await readAvailableRequest(userId, requestId, browserBindingHash, query)
  assertOAuthClientMayAuthorizeResource(request, request.resource)
  const result = await recordDenial(request, query)
  await query.commit()
  return result
}

async function readAvailableRequest(
  userId: string,
  requestId: string,
  browserBindingHash: string,
  query: TransactionQuery,
): Promise<AuthorizationRequestRow> {
  const request = await readAuthorizationRequestForDecision(
    userId,
    requestId,
    browserBindingHash,
    query,
  )
  if (!request) {
    throw new OAuthProtocolError('access_denied', 'authorization request is unavailable', 403)
  }
  return request
}

async function approveAuthorizationRequest(
  authentication: RecentAuthentication,
  request: AuthorizationRequestRow,
  mfaVerifiedAt: number | undefined,
): Promise<string> {
  const grantId = await recordAuthorizationApproval(authentication, request, mfaVerifiedAt)
  const rawCode = generateOpaqueToken('voucha_code_')
  await insertAuthorizationCode(request, grantId, rawCode, authentication.query)
  return rawCode
}
async function recordAuthorizationApproval(
  authentication: RecentAuthentication,
  request: AuthorizationRequestRow,
  mfaVerifiedAt: number | undefined,
): Promise<string> {
  const grantId = await recordOAuthGrantConsent(authentication, request, mfaVerifiedAt)
  await insertConsentDecision(request, 'approve', grantId, authentication.query)
  return grantId
}
async function insertAuthorizationCode(
  request: AuthorizationRequestRow,
  grantId: string,
  rawCode: string,
  query: TransactionQuery,
): Promise<void> {
  await query(
    `/* insertAuthorizationCode */ INSERT INTO oauth_authorization_codes (
       id, code_hash, grant_id, redirect_uri, resource, scopes, code_challenge, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6::api_scopes[], $7, $8)`,
    [
      uuidv7(),
      hashToken(OAUTH_SECRET_PURPOSES.authorizationCode, rawCode),
      grantId,
      request.redirect_uri,
      request.resource,
      request.scopes,
      request.code_challenge,
      new Date(Date.now() + AUTHORIZATION_CODE_TTL_MS),
    ],
  )
}

async function readAuthorizationRequestForDecision(
  userId: string,
  requestId: string,
  browserBindingHash: string,
  query: TransactionQuery,
): Promise<AuthorizationRequestRow | null> {
  const result = await query<AuthorizationRequestRow>(
    `/* readAuthorizationRequestForDecision */ SELECT request.id, request.client_id, request.user_id, request.redirect_uri, request.client_state,
       request.resource, request.scopes::text[] AS scopes, request.code_challenge, client.owner_user_id,
       client.scopes::text[] AS client_scopes, client.redirect_uris, client.metadata_url
     FROM oauth_authorization_requests AS request
     JOIN oauth_clients AS client ON client.id = request.client_id
     WHERE request.id = $1
       AND request.user_id = $2
       AND request.browser_binding_hash = $3
       AND request.approved_at IS NULL
       AND request.denied_at IS NULL
       AND request.expires_at > CURRENT_TIMESTAMP
       AND client.revoked_at IS NULL
     AND EXISTS (SELECT 1 FROM users WHERE users.id = request.user_id AND users.deleted_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = request.user_id AND lifted_at IS NULL)
       AND (client.owner_user_id IS NULL OR EXISTS (
         SELECT 1 FROM users WHERE users.id = client.owner_user_id AND users.deleted_at IS NULL
       ))`,
    [requestId, userId, browserBindingHash],
  )
  const request = result.rows[0]
  return request &&
    matchesRegisteredRedirectUri(request.redirect_uri, request.redirect_uris) &&
    hasEveryScope(request.client_scopes, request.scopes)
    ? request
    : null
}
