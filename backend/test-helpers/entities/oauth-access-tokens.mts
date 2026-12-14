import { randomBytes } from 'node:crypto'
import { write } from '@data-stores/psql'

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
