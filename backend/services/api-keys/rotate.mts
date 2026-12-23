import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import createError from 'http-errors'
import {
  withRecentAuthentication,
  type ReAuthenticationClaim,
  type RecentAuthentication,
} from '@services/mfa/recent-authentication'
import { generateApiKey } from './generate.mts'
import { addKeyHashToBloomFilter } from './bloom-filter.mts'
import { getActiveApiKeyOwnerRole } from './lifetime.mts'
import { registerApiKeyIssuedEmail } from './issue-notification.mts'
import type { ApiKey } from './types.mts'

type RotatedApiKey = { apiKey: ApiKey; rawKey: string; keyHash: Buffer }

/** Spends the claim's proof in the transaction that replaces the key. */
export async function rotateApiKey(
  claim: ReAuthenticationClaim,
  id: string,
): Promise<{ apiKey: ApiKey; rawKey: string }> {
  const rotated = await withRecentAuthentication(claim, async authentication => {
    const replacement = await rotateApiKeyInTransaction(authentication.query, authentication, id)
    await registerApiKeyIssuedEmail(authentication, claim, 'rotated')
    return replacement
  })
  await addKeyHashToBloomFilter(rotated.keyHash)
  return { apiKey: rotated.apiKey, rawKey: rotated.rawKey }
}

async function rotateApiKeyInTransaction(
  query: TransactionQuery,
  authentication: RecentAuthentication,
  id: string,
): Promise<RotatedApiKey> {
  const { userId } = authentication
  const isAdministrator = await getActiveApiKeyOwnerRole(query, userId)
  // lock-reason: prevents: issuing two live successors or replacing a revoked key; writer: rotateApiKey vs another rotation or revocation.
  const { rows } = await query(sql`/* rotateApiKey */
    SELECT id, type, revoked_at, replaced_by_api_key_id, expires_at <= NOW() AS is_expired
    FROM api_keys WHERE id = ${id}::uuid AND user_id = ${userId}::uuid FOR UPDATE
  `)
  const old = rows[0] as
    | Pick<ApiKey, 'id' | 'type' | 'revoked_at' | 'replaced_by_api_key_id'>
    | undefined
  if (!old) throw createError(404, 'API key not found')
  if (old.revoked_at || old.replaced_by_api_key_id || rows[0]!.is_expired) {
    throw createError(409, 'API key is inactive or already replaced')
  }
  const { rawKey, prefix, keyHash } = generateApiKey(authentication, old.type)
  const replacement = await query<ApiKey>(sql`/* rotateApiKey */
    WITH new_key AS (SELECT uuidv7() AS id)
    INSERT INTO api_keys (id, user_id, prefix, key_hash, type, label, scopes, expires_at)
    SELECT new_key.id, user_id, ${prefix}, ${keyHash}, type, label, scopes,
      CASE
        WHEN ${isAdministrator} AND (expires_at IS NULL OR expires_at > created_at + INTERVAL '2160 hours')
          THEN uuid_extract_timestamp(new_key.id) + INTERVAL '720 hours'
        WHEN expires_at IS NULL THEN NULL
        ELSE uuid_extract_timestamp(new_key.id) + EXTRACT(EPOCH FROM (expires_at - created_at)) * INTERVAL '1 second'
      END
    FROM api_keys CROSS JOIN new_key WHERE api_keys.id = ${id}::uuid
      AND EXISTS (SELECT 1 FROM users WHERE id = ${userId}::uuid AND deleted_at IS NULL)
    RETURNING id, user_id, prefix, type, label, scopes::text[] AS permissions, created_at, last_used_at,
      revoked_at, expires_at, replaced_by_api_key_id, expiry_reminder_sent_at, updated_at
  `)
  const apiKey = replacement.rows[0]
  if (!apiKey) throw createError(404, 'User not found')
  await query(sql`/* linkRotatedApiKey */
    UPDATE api_keys SET replaced_by_api_key_id = ${apiKey.id}::uuid,
      expires_at = LEAST(expires_at, NOW() + INTERVAL '24 hours')
    WHERE id = ${id}::uuid
  `)
  return { apiKey, rawKey, keyHash }
}
