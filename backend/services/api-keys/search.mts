import type { QueryOptions } from '@data-stores/psql/types'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import onError from '@modules/on-error'
import type { ApiKey } from './types.mts'

export async function searchApiKeys(
  currentUserId: string,
  options: QueryOptions & { limit?: number; afterId?: string } = {},
) {
  const limit = options.limit ?? 25
  try {
    const query = sql`/* searchApiKeys */
      SELECT id, user_id, prefix, type, label, scopes::text[] AS permissions, created_at, last_used_at,
        revoked_at, expires_at, replaced_by_api_key_id, expiry_reminder_sent_at, updated_at
      FROM api_keys
      WHERE user_id = ${currentUserId}
        AND revoked_at IS NULL
    `
    // Compare both index columns so the continuation can seek within active keys for the owner.
    if (options.afterId)
      query.append(sql` AND (user_id, id) < (${currentUserId}, ${options.afterId})`)
    // Use the same unknown LIMIT estimate in both plan modes to favor the ordered index.
    query.append(sql` ORDER BY id DESC LIMIT (SELECT ${limit + 1}::integer)`)
    const { rows } = await read<ApiKey>(query, options)
    const hasNextPage = rows.length > limit
    const results = rows.slice(0, limit)
    return { results, hasNextPage }
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    throw err
  }
}
