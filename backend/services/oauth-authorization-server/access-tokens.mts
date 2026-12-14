import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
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
  needs_touch: boolean
  touched_row: boolean
}

// A token authenticates only to the canonical resource it was issued for.
export async function validateOAuthAccessToken(
  rawToken: string,
  audience: OAuthResourceAudience,
): Promise<OAuthAccessPrincipal | null> {
  await using query = await beginTransaction()
  const tokenHash = hashToken(OAUTH_SECRET_PURPOSES.accessToken, rawToken)
  const activeParticipantIds = await readActiveOAuthParticipantUsers(
    await readAccessTokenParticipants(tokenHash, query),
    query,
  )
  const lastUsedWriteIntervalSeconds = getOAuthAccessTokenLastUsedWriteIntervalSeconds()
  let principal = await readAndTouchAccessToken(
    tokenHash,
    audience,
    lastUsedWriteIntervalSeconds,
    query,
  )
  if (principal?.needs_touch && !principal.touched_row) {
    // Re-read authority in a fresh READ COMMITTED snapshot when a concurrent writer changed the
    // token row while touched waited for the row lock (for example, direct token revocation).
    principal = await readAndTouchAccessToken(tokenHash, audience, null, query)
  }
  if (
    !principal ||
    (principal.session_id !== null && (await isSessionRevoked(principal.session_id))) ||
    !activeParticipantIds.has(principal.user_id) ||
    (principal.owner_user_id && !activeParticipantIds.has(principal.owner_user_id))
  ) {
    await query.commit()
    return null
  }
  await query.commit()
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

async function readAndTouchAccessToken(
  tokenHash: string,
  audience: OAuthResourceAudience,
  lastUsedWriteIntervalSeconds: number | null,
  query: TransactionQuery,
): Promise<AccessTokenCandidateRow | undefined> {
  const result = await query<AccessTokenCandidateRow>(
    `/* validateOAuthAccessToken */
     WITH candidate AS MATERIALIZED (
       SELECT
         access.id AS access_token_id,
         access.last_used_at,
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
         ))
     ),
     touched AS (
       UPDATE oauth_access_tokens AS access
       SET last_used_at = CURRENT_TIMESTAMP
       FROM candidate
       WHERE access.id = candidate.access_token_id
         AND $4::integer IS NOT NULL
         AND access.revoked_at IS NULL
         AND (
           candidate.last_used_at IS NULL
           OR candidate.last_used_at <= CURRENT_TIMESTAMP - make_interval(secs => $4::integer)
         )
         AND (
           access.last_used_at IS NULL
           OR access.last_used_at <= CURRENT_TIMESTAMP - make_interval(secs => $4::integer)
         )
       RETURNING access.id
     )
     SELECT
       candidate.oauth_client_id,
       candidate.client_id,
       candidate.owner_user_id,
       candidate.grant_id,
       candidate.user_id,
       candidate.session_id,
       candidate.resource,
       candidate.scopes,
       candidate.expires_at,
       (
         $4::integer IS NOT NULL
         AND (
           candidate.last_used_at IS NULL
           OR candidate.last_used_at <= CURRENT_TIMESTAMP - make_interval(secs => $4::integer)
         )
       ) AS needs_touch,
       EXISTS (SELECT 1 FROM touched) AS touched_row
     FROM candidate`,
    [
      tokenHash,
      getOAuthResourceUrl(audience),
      audience === 'admin' || audience === 'legal',
      lastUsedWriteIntervalSeconds,
    ],
  )
  return result.rows[0]
}

async function readAccessTokenParticipants(
  tokenHash: string,
  query: TransactionQuery,
): Promise<(string | null)[]> {
  const result = await query<{ user_id: string; owner_user_id: string | null }>(
    `/* validateOAuthAccessToken participants */ SELECT oauth_grant.user_id, client.owner_user_id
     FROM oauth_access_tokens AS access
     JOIN oauth_grants AS oauth_grant ON oauth_grant.id = access.grant_id
     JOIN oauth_clients AS client ON client.id = oauth_grant.client_id
     WHERE access.token_hash = $1`,
    [tokenHash],
  )
  const row = result.rows[0]
  return row ? [row.user_id, row.owner_user_id] : []
}
