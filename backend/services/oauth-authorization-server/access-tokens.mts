import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { hashToken } from '@modules/token-secrets'
import { getOAuthAccessTokenLastUsedWriteIntervalSeconds } from './config.mts'
import { OAUTH_ACCESS_TOKEN_PREFIX, OAUTH_SECRET_PURPOSES } from './constants.mts'
import { readActiveOAuthParticipantUsers } from './active-users.mts'
import { isSessionRevoked } from '@services/jwt-session'
import { getOAuthResourceUrl, type OAuthResourceAudience } from './resources.mts'
import type { OAuthAccessPrincipal } from './types.mts'

export function isOAuthAccessToken(rawToken: string): boolean {
  return rawToken.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)
}

type AccessTokenCandidateRow = OAuthAccessPrincipal & {
  owner_user_id: string | null
  session_id: string | null
}

// A token authenticates only to the canonical resource it was issued for.
export async function validateOAuthAccessToken(
  rawToken: string,
  audience: OAuthResourceAudience,
): Promise<OAuthAccessPrincipal | null> {
  const tokenHash = hashToken(OAUTH_SECRET_PURPOSES.accessToken, rawToken)
  const participants = await readAccessTokenParticipants(tokenHash)
  if (
    !participants ||
    (participants.session_id !== null && (await isSessionRevoked(participants.session_id)))
  )
    return null

  await using query = await beginTransaction()
  await query(
    `/* validateOAuthAccessToken participants */
       UPDATE oauth_access_tokens
       SET last_used_at = CURRENT_TIMESTAMP
       WHERE token_hash = $1
         AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
         AND (last_used_at IS NULL OR last_used_at <= CURRENT_TIMESTAMP - make_interval(secs => $2::integer))`,
    [tokenHash, getOAuthAccessTokenLastUsedWriteIntervalSeconds()],
  )
  const activeParticipantIds = await readActiveOAuthParticipantUsers(
    [participants.user_id, participants.owner_user_id],
    query,
  )
  // Use a fresh READ COMMITTED snapshot after any wait on the token row. A sibling
  // touch can suppress our write, while a revocation must invalidate the principal.
  const principal = await readAccessToken(tokenHash, audience, query)
  if (
    !principal ||
    principal.session_id !== participants.session_id ||
    !activeParticipantIds.has(principal.user_id) ||
    (principal.owner_user_id && !activeParticipantIds.has(principal.owner_user_id))
  ) {
    await query.rollback()
    return null
  }
  await query.commit()
  // A Valkey-only logout can land while the touch waits on another writer.
  // Reject it even though this racing attempt may have updated last_used_at.
  if (principal.session_id !== null && (await isSessionRevoked(principal.session_id))) return null
  return {
    oauth_client_id: principal.oauth_client_id,
    client_id: principal.client_id,
    grant_id: principal.grant_id,
    user_id: principal.user_id,
    resource: principal.resource,
    scopes: principal.scopes,
    expires_at: principal.expires_at,
  }
}

async function readAccessToken(
  tokenHash: string,
  audience: OAuthResourceAudience,
  query: TransactionQuery,
): Promise<AccessTokenCandidateRow | undefined> {
  const result = await query<AccessTokenCandidateRow>(
    `/* validateOAuthAccessToken */
     SELECT
       client.id AS oauth_client_id,
       client.client_identifier AS client_id,
       client.owner_user_id,
       oauth_grant.id AS grant_id,
       oauth_grant.user_id,
       oauth_grant.session_id,
       access.resource,
       access.scopes::text[] AS scopes,
       access.expires_at
     FROM oauth_access_tokens AS access
     JOIN oauth_grants AS oauth_grant ON oauth_grant.id = access.grant_id
     JOIN oauth_clients AS client ON client.id = oauth_grant.client_id
     WHERE access.token_hash = $1
       AND access.revoked_at IS NULL
       AND (access.refresh_family_id IS NULL OR EXISTS (
         SELECT 1 FROM oauth_refresh_token_families AS family
         WHERE family.id = access.refresh_family_id AND family.revoked_at IS NULL
       ))
       AND access.expires_at > CURRENT_TIMESTAMP
       AND oauth_grant.revoked_at IS NULL
       AND (oauth_grant.session_id IS NULL OR EXISTS (
         SELECT 1 FROM user_sessions AS session
         WHERE session.id = oauth_grant.session_id
           AND session.user_id = oauth_grant.user_id
           AND session.authentication_origin = 'native'
           AND session.revoked_at IS NULL
           AND session.expires_at > CURRENT_TIMESTAMP
       ))
       AND client.revoked_at IS NULL
       AND EXISTS (
         SELECT 1 FROM users WHERE users.id = oauth_grant.user_id AND users.deleted_at IS NULL
       )
       AND (oauth_grant.session_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM user_suspensions AS suspension
         WHERE suspension.user_id = oauth_grant.user_id AND suspension.lifted_at IS NULL
       ))
       AND (
         client.owner_user_id IS NULL OR EXISTS (
           SELECT 1 FROM users WHERE users.id = client.owner_user_id AND users.deleted_at IS NULL
         )
       )
       AND access.resource = $2
       AND ($3::boolean = FALSE OR (
         oauth_grant.mfa_verified_at IS NOT NULL
         AND (EXISTS (SELECT 1 FROM user_passkeys WHERE user_id = oauth_grant.user_id)
           OR EXISTS (SELECT 1 FROM user_totp_authenticators WHERE user_id = oauth_grant.user_id AND verified_at IS NOT NULL))
       ))`,
    [tokenHash, getOAuthResourceUrl(audience), audience === 'admin' || audience === 'legal'],
  )
  return result.rows[0]
}

async function readAccessTokenParticipants(tokenHash: string) {
  const result = await write<{
    user_id: string
    owner_user_id: string | null
    session_id: string | null
  }>(
    `/* validateOAuthAccessToken binding */
     SELECT oauth_grant.user_id, client.owner_user_id, oauth_grant.session_id
     FROM oauth_access_tokens AS access
     JOIN oauth_grants AS oauth_grant ON oauth_grant.id = access.grant_id
     JOIN oauth_clients AS client ON client.id = oauth_grant.client_id
     WHERE access.token_hash = $1`,
    [tokenHash],
  )
  return result.rows[0]
}
