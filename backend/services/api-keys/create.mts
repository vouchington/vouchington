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
import { registerApiKeyIssuedEmail } from './issue-notification.mts'
import type { ApiKey } from './types.mts'
import type { ApiKeyType } from './format.mts'
import { validateApiKeyCreationScopeSet } from './permissions.mts'
import {
  getActiveApiKeyOwnerRole,
  resolveApiKeyLifetimeDays,
  type ApiKeyLifetimeDays,
} from './lifetime.mts'

type NewApiKey = {
  type: ApiKeyType
  label: string
  permissions: readonly string[]
  lifetimeDays?: ApiKeyLifetimeDays
}

/** Spends the claim's proof in the transaction that inserts the key. */
export async function createApiKey(
  claim: ReAuthenticationClaim,
  type: ApiKeyType,
  label: string,
  permissions: readonly string[],
  lifetimeDays?: ApiKeyLifetimeDays,
): Promise<{ apiKey: ApiKey; rawKey: string }> {
  const { apiKey, rawKey, keyHash } = await withRecentAuthentication(
    claim,
    async authentication => {
      const inserted = await insertApiKey(authentication.query, authentication, {
        type,
        label,
        permissions,
        lifetimeDays,
      })
      await registerApiKeyIssuedEmail(authentication, claim, 'created')
      return inserted
    },
  )
  await addKeyHashToBloomFilter(keyHash)
  return { apiKey, rawKey }
}

async function insertApiKey(
  query: TransactionQuery,
  authentication: RecentAuthentication,
  { type, label, permissions, lifetimeDays }: NewApiKey,
): Promise<{ apiKey: ApiKey; rawKey: string; keyHash: Buffer }> {
  const { userId } = authentication
  const { rawKey, prefix, keyHash } = generateApiKey(authentication, type)
  const isAdministrator = await getActiveApiKeyOwnerRole(query, userId)
  const days = resolveApiKeyLifetimeDays(isAdministrator, lifetimeDays)
  const permissionResult = validateApiKeyCreationScopeSet(type, permissions)
  if (!permissionResult.valid) throw new Error(`createApiKey: ${permissionResult.error}`)
  const { rows } = await query<ApiKey>(sql`/* createApiKey */
      WITH new_key AS (SELECT uuidv7() AS id)
      INSERT INTO api_keys (id, user_id, prefix, key_hash, type, label, scopes, expires_at)
      SELECT new_key.id,
        ${userId}::uuid,
        ${prefix},
        ${keyHash},
        ${type},
        ${label},
        ${permissionResult.permissions}::api_scopes[],
        CASE WHEN ${days}::integer IS NULL THEN NULL
          ELSE uuid_extract_timestamp(new_key.id) + ${days}::integer * INTERVAL '24 hours' END
      FROM new_key
      WHERE EXISTS (SELECT 1 FROM users WHERE id = ${userId}::uuid AND deleted_at IS NULL)
      RETURNING id, user_id, prefix, type, label, scopes::text[] AS permissions, created_at, last_used_at,
        revoked_at, expires_at, replaced_by_api_key_id, expiry_reminder_sent_at, updated_at
    `)
  const apiKey = rows[0]
  if (!apiKey) throw createError(404, 'User not found')
  return { apiKey, rawKey, keyHash }
}
