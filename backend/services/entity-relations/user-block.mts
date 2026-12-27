import type { TransactionQuery } from '@data-stores/psql'
import { USER_FOLLOW_BLOCKED } from '@modules/on-error/error-codes'
import { createCodedError } from '@vouchington/sentry'
import sql from 'sql-template-strings'
import { evictOwnerMetricsAfterCommit } from './owner-metrics-eviction.mts'

type Pair = { subject_id: string; object_id: string }

export async function assertFollowsAllowed(query: TransactionQuery, pairs: Pair[]) {
  const { rows } = await query(sql`/* assertFollowsAllowed */
    SELECT 1 FROM relation__user__block__user b
    JOIN unnest(${pairs.map(p => p.subject_id)}::uuid[], ${pairs.map(p => p.object_id)}::uuid[])
      AS follows(follower, author)
      ON b.subject_id = follows.author AND b.object_id = follows.follower
    WHERE b.deleted_at IS NULL
    LIMIT 1
  `)
  if (rows.length)
    throw createCodedError(403, 'You cannot follow this person.', USER_FOLLOW_BLOCKED)
}

export async function removeBlockedFollowers(query: TransactionQuery, blocks: Pair[]) {
  const { rows } = await query<Pair>(sql`/* removeBlockedFollowers */
    UPDATE relation__user__follow__user f
    SET deleted_at = NOW(), deleted_by_id = b.author
    FROM unnest(${blocks.map(b => b.subject_id)}::uuid[], ${blocks.map(b => b.object_id)}::uuid[])
      AS b(author, follower)
    WHERE f.subject_id = b.follower AND f.object_id = b.author AND f.deleted_at IS NULL
    RETURNING f.subject_id, f.object_id
  `)
  evictOwnerMetricsAfterCommit(query, 'relation__user__follow__user', rows)
}

// lock-reason: prevents: a concurrent follow surviving the block. The follow writer takes
// FOR SHARE on the follower before checking blocks. Take both sides in account deletion order.
export async function lockBlockParticipants(
  query: TransactionQuery,
  authors: readonly string[],
  followers: readonly string[],
): Promise<void> {
  await query(sql`/* lockBlockParticipants */
    SELECT fn_lock_active_user_for_mutation(ordered.user_id, ordered.user_id = ANY(${followers}::uuid[]))
    FROM (
      SELECT DISTINCT unnest(${[...authors, ...followers]}::uuid[]) AS user_id
      ORDER BY user_id
    ) ordered
  `)
}
