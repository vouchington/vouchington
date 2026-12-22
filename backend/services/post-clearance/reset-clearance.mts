import { beginTransaction, withTransactionOptions, type QueryOptions } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { invalidate } from '@services/entity-cache/invalidate'
import { recordPostPublicationChanges } from '@services/post-publication'

/**
 * Resets a post back to pending when content changes. A proof-expiry rejection stays in force until
 * a staff decision or appeal restores the post. Provider outcomes remain on their content version.
 */
export async function resetPostClearance(
  postId: string,
  changedById?: string | null,
  options: QueryOptions = {},
): Promise<boolean> {
  const changed = await runInTransaction(options, query =>
    resetLockedPostClearances(query, [postId], changedById),
  )
  if (changed.size && !options.query) await invalidate.posts(postId)
  return changed.size > 0
}

/** Multi-post callers already hold the page's post locks in ascending order. */
export async function resetLockedPostClearances(
  query: TransactionQuery,
  postIds: readonly string[],
  changedById?: string | null,
): Promise<Set<string>> {
  const { rows } = await query<{ id: string }>(
    `/* resetPostClearance:advanceVersion */
    UPDATE posts
    SET clearance_version = clearance_version + 1
    WHERE id = ANY($1::uuid[])
      AND (rejected_at IS NULL OR clearance_public_reason_code IS DISTINCT FROM 'proof_deadline_expired')
      AND (
        approved_at IS NOT NULL
        OR rejected_at IS NOT NULL
        OR in_review_at IS NOT NULL
        OR clearance_changed_at IS NOT NULL
      ) RETURNING id`,
    [postIds],
  )
  const changed = new Set(rows.map(row => row.id))
  if (!changed.size) return changed
  const ids = [...changed].toSorted()

  // Append the receipt after the version write settles concurrent changes to this post.
  await query(
    `/* resetPostClearance */
    WITH inserted_change AS (
      INSERT INTO post_clearance_changes (post_id, change_type, changed_by_id)
      SELECT id, 'reset_to_pending', $2 FROM unnest($1::uuid[]) AS input(id) ORDER BY id
      RETURNING post_id, created_at, changed_by_id
    )
    UPDATE posts
    SET
      clearance_changed_at = inserted_change.created_at,
      clearance_changed_by_id = inserted_change.changed_by_id,
      clearance_public_reason_code = NULL,
      clearance_is_platform_override = FALSE,
      approved_at = NULL,
      rejected_at = NULL,
      in_review_at = NULL
    FROM inserted_change
    WHERE posts.id = inserted_change.post_id`,
    [ids, changedById ?? null],
  )
  await recordPostPublicationChanges(
    query,
    'post_clearance_changed',
    ids.map(postId => ({ postId })),
  )
  return changed
}

async function runInTransaction<Result>(
  options: QueryOptions,
  run: (query: TransactionQuery) => Promise<Result>,
): Promise<Result> {
  if (options.query || options.client) return withTransactionOptions(options, run)
  await using transaction = await beginTransaction()
  const result = await run(transaction)
  await transaction.commit()
  return result
}
