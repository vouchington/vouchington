import { registerPostCommitAction, write, type TransactionQuery } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import type { PostPublicationReason } from './types.mts'

// A profile count filters on neither topics, related URLs nor ratings.
const REASONS_THAT_KEEP_PROFILE_COUNTS = new Set<PostPublicationReason>([
  'post_topics_changed',
  'post_related_urls_changed',
  'post_ratings_changed',
])

export function changesProfileCounts(reason: PostPublicationReason): boolean {
  return !REASONS_THAT_KEEP_PROFILE_COUNTS.has(reason)
}

/**
 * For post changes that capture no author. Once they commit, evicts the profile metrics of each
 * post's author, so the author's next read counts the change.
 */
export function evictPostAuthorMetricsAfterCommit(
  query: TransactionQuery,
  postIds: readonly string[],
): void {
  if (postIds.length === 0) return
  registerPostCommitAction(query, () => evictInOneLookup(postIds))
}

let pending: { postIds: Set<string>; evicted: Promise<void> } | undefined

/** A commit starts its actions together, so one lookup covers every change it recorded. */
function evictInOneLookup(postIds: readonly string[]): Promise<void> {
  if (!pending) {
    const batched = new Set<string>()
    const evicted = Promise.resolve().then(() => {
      pending = undefined
      return evictAuthorMetrics([...batched])
    })
    pending = { postIds: batched, evicted }
  }
  for (const postId of postIds) pending.postIds.add(postId)
  return pending.evicted
}

async function evictAuthorMetrics(postIds: readonly string[]): Promise<void> {
  // The primary: a replica may not have a post created by the transaction that just committed.
  const { rows } = await write<{ created_by_id: string }>(
    `/* evictPostAuthorMetrics */
    SELECT DISTINCT created_by_id
    FROM posts
    WHERE id = ANY($1::uuid[]) AND created_by_id IS NOT NULL`,
    [postIds],
  )
  if (rows.length > 0) await invalidate.profile_metrics_by_id(...rows.map(row => row.created_by_id))
}
