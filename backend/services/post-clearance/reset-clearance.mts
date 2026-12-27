import { beginTransaction, withTransactionOptions, type QueryOptions } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { invalidate } from '@services/entity-cache/invalidate'
import { recordPostPublicationChanges } from '@services/post-publication'

/**
 * Resets a post back to pending when content changes, or to in review when staff had rejected or
 * held it, so staff must approve the new content. A proof-expiry rejection stays in force until a
 * staff decision or appeal restores the post. Provider outcomes remain on their content version.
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
  const { rows } = await query<{ id: string; root_post_id: string | null }>(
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
      ) RETURNING id, root_post_id`,
    [postIds],
  )
  const changed = new Set(rows.map(row => row.id))
  if (!changed.size) return changed
  const ids = [...changed].toSorted()

  // Append the receipt after the version write settles concurrent changes to this post.
  // A staff decision stands until a later approval: the newest platform override or approval in the
  // history says which. Automatic holds and rejections are neither, so they never count as staff's.
  // An automatic approval does count, but it cannot replace a standing staff hold: the clearance
  // gate skips a post under a platform override. A post staff still hold goes to review, where that
  // gate cannot approve it.
  await query(
    `/* resetPostClearance */
    WITH input AS (
      SELECT id FROM unnest($1::uuid[]) AS input(id)
    ),
    latest_decision AS (
      SELECT input.id AS post_id, (
        -- cross-partition: reads all retained history; retention removes it after 72 months
        SELECT change.id
        FROM post_clearance_changes change
        WHERE change.post_id = input.id
          AND (change.is_platform_override OR change.change_type = 'approve')
        ORDER BY change.id DESC
        LIMIT 1
      ) AS change_id
      FROM input
    ),
    staff_held AS (
      SELECT change.post_id, change.changed_by_id
      FROM latest_decision
      JOIN post_clearance_changes change ON change.id = latest_decision.change_id
      WHERE change.change_type <> 'approve'
    ),
    inserted_change AS (
      INSERT INTO post_clearance_changes (post_id, change_type, changed_by_id, public_reason_code)
      SELECT input.id,
        CASE WHEN staff_held.post_id IS NULL
          THEN 'reset_to_pending' ELSE 'mark_in_review' END::post_clearance_change_types,
        $2,
        CASE WHEN staff_held.post_id IS NOT NULL THEN 'moderation_review_required' END
      FROM input
      LEFT JOIN staff_held ON staff_held.post_id = input.id
      ORDER BY input.id
      RETURNING post_id, created_at, changed_by_id, change_type, public_reason_code
    )
    UPDATE posts
    SET
      clearance_changed_at = inserted_change.created_at,
      clearance_changed_by_id = CASE WHEN inserted_change.change_type = 'mark_in_review'
        THEN (SELECT changed_by_id FROM staff_held WHERE post_id = posts.id)
        ELSE inserted_change.changed_by_id END,
      clearance_public_reason_code = inserted_change.public_reason_code,
      clearance_is_platform_override = inserted_change.change_type = 'mark_in_review',
      approved_at = NULL,
      rejected_at = NULL,
      in_review_at = CASE WHEN inserted_change.change_type = 'mark_in_review'
        THEN inserted_change.created_at END
    FROM inserted_change
    WHERE posts.id = inserted_change.post_id`,
    [ids, changedById ?? null],
  )
  await recordPostPublicationChanges(
    query,
    'post_clearance_changed',
    rows.map(row => ({
      postId: row.id,
      impactedPostIds: row.root_post_id ? [row.root_post_id] : [],
    })),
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
