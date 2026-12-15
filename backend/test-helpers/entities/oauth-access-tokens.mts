import { randomBytes } from 'node:crypto'
import { beginTransaction, read, write } from '@data-stores/psql'
import { hashToken } from '@modules/token-secrets'
import { waitForBlockedTestWriters } from '../postgres-lock-wait.mts'
import { OAUTH_SECRET_PURPOSES } from '../../services/oauth-authorization-server/constants.mts'

/** Seed access token rows with explicit `last_used_at` timestamps for a grant. */
export async function seedTestOAuthAccessTokens(
  tokens: readonly { grantId: string; lastUsedAt: Date | null; resource: string }[],
): Promise<void> {
  if (tokens.length === 0) return
  const grantIds = tokens.map(token => token.grantId)
  const tokenHashes = tokens.map(() => randomBytes(32).toString('hex'))
  const resources = tokens.map(token => token.resource)
  const lastUsedAt = tokens.map(token => token.lastUsedAt)
  await write(
    `/* seedTestOAuthAccessTokens */
     INSERT INTO oauth_access_tokens (grant_id, token_hash, resource, scopes, expires_at, last_used_at)
     SELECT
       row_input.grant_id,
       row_input.token_hash,
       row_input.resource,
       ARRAY['mcp.user:read']::api_scopes[],
       CURRENT_TIMESTAMP + interval '1 day',
       row_input.last_used_at
     FROM UNNEST($1::uuid[], $2::text[], $3::text[], $4::timestamptz[]) AS row_input(
       grant_id,
       token_hash,
       resource,
       last_used_at
     )`,
    [grantIds, tokenHashes, resources, lastUsedAt],
  )
}

/** Read current heap tuple location (`ctid`) and `last_used_at` for one raw access token. */
export async function getTestOAuthAccessTokenWriteState(
  rawToken: string,
): Promise<{ ctid: string; last_used_at: Date | null } | null> {
  const { rows } = await read<{ ctid: string; last_used_at: Date | null }>(
    `/* getTestOAuthAccessTokenWriteState */
     SELECT ctid::text AS ctid, last_used_at
     FROM oauth_access_tokens
     WHERE token_hash = $1`,
    [hashToken(OAUTH_SECRET_PURPOSES.accessToken, rawToken)],
  )
  return rows[0] ?? null
}

/** Set `last_used_at` directly for one raw access token to test interval expiry. */
export async function setTestOAuthAccessTokenLastUsedAt(
  rawToken: string,
  lastUsedAt: Date | null,
): Promise<void> {
  await write(
    `/* setTestOAuthAccessTokenLastUsedAt */
     UPDATE oauth_access_tokens
     SET last_used_at = $2
     WHERE token_hash = $1`,
    [hashToken(OAUTH_SECRET_PURPOSES.accessToken, rawToken), lastUsedAt],
  )
}

/** Revoke one access token inside a paused transaction until commit or release. */
export async function startPausedTestOAuthAccessTokenRevocation(rawToken: string): Promise<{
  waitForWriters: (marker: string, count: number) => Promise<void>
  commit: () => Promise<void>
  release: () => void
  completed: Promise<void>
}> {
  const locked = Promise.withResolvers<void>()
  const decision = Promise.withResolvers<'commit' | 'abort'>()
  let waitFn: ((marker: string, count: number) => Promise<void>) | undefined
  const completed = (async () => {
    await using query = await beginTransaction()
    await query(
      `/* startPausedTestOAuthAccessTokenRevocation */
       UPDATE oauth_access_tokens
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE token_hash = $1`,
      [hashToken(OAUTH_SECRET_PURPOSES.accessToken, rawToken)],
    )
    waitFn = (marker, count) => waitForBlockedTestWriters(query, marker, count)
    locked.resolve()
    if ((await decision.promise) === 'abort') return
    await query.commit()
  })()
  void completed.catch(locked.reject)
  await locked.promise
  if (!waitFn) throw new Error('Test revocation did not acquire PostgreSQL lock')
  return {
    waitForWriters: waitFn,
    commit: async () => {
      decision.resolve('commit')
      await completed
    },
    release: () => decision.resolve('abort'),
    completed,
  }
}
