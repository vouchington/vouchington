import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { validateUUID } from '@modules/utils'
import { getReferralLinkCleanupBatchSize } from './work-limits.mts'

/**
 * Internal lifecycle helpers for unfurled child referral links. These bypass the
 * public immutability guard in update.mts/delete.mts/activate.mts on purpose — they
 * are the only sanctioned way children are ever soft-deleted or reconciled, called
 * from the unfurl processor, the parent-delete cascade, and the membership
 * downgrade/expiry cleanup path.
 */

/** Returns the referral programs of the children it deleted, so callers can clear their caches. */
export async function softDeleteChildrenOfParent(
  parentLinkId: string,
  options?: QueryOptions,
): Promise<string[]> {
  validateUUID(parentLinkId)

  const { rows } = await write<{ referral_program_topic_id: string }>(
    sql`/* softDeleteChildrenOfParent */
      -- no-mistakes-disable-next-line postgres-bounded-statements -- The active-parent index scopes the parent-deletion cascade. Every active child must be retired before the caller invalidates the returned referral programs.
      UPDATE user_referral_program_links
      SET deleted_at = CURRENT_TIMESTAMP
      WHERE parent_link_id = ${parentLinkId}
        AND deleted_at IS NULL
      RETURNING referral_program_topic_id
    `,
    options,
  )
  return rows.map(row => row.referral_program_topic_id)
}

export async function softDeleteChildrenForUser(
  userId: string,
  options?: QueryOptions,
): Promise<void> {
  validateUUID(userId)

  const batchSize = getReferralLinkCleanupBatchSize()
  // This synchronous lifecycle operation must finish the whole user's cleanup before returning.
  /* oxlint-disable no-await-in-loop -- ordered page operations depend on the preceding page */
  for (;;) {
    // no-mistakes-disable-next-line query-reached-per-item: each iteration updates one validated child-link page; this synchronous lifecycle operation must complete before returning
    const { rows } = await write<{ has_candidates: boolean }>(
      sql`/* softDeleteChildrenForUser */
        WITH page AS MATERIALIZED (
          SELECT id FROM user_referral_program_links
          WHERE user_id = ${userId}
            AND parent_link_id IS NOT NULL
            AND deleted_at IS NULL
          ORDER BY referral_program_topic_id, url_id
          LIMIT ${batchSize}
        ), removed AS (
          UPDATE user_referral_program_links
          SET deleted_at = CURRENT_TIMESTAMP
          WHERE user_id = ${userId}
            AND parent_link_id IS NOT NULL
            AND deleted_at IS NULL
            AND id IN (SELECT id FROM page)
        )
        SELECT EXISTS (SELECT 1 FROM page) AS has_candidates
      `,
      options,
    )
    // A concurrent parent deletion can retire every selected child while more pages remain.
    if (!rows[0]?.has_candidates) break
  }
  /* oxlint-enable no-await-in-loop */
}

/**
 * Soft-deletes any active child of `parentLinkId` whose url_id is not in `keepUrlIds` and returns
 * the referral programs of the children it deleted, so callers can clear their caches.
 */
export async function reconcileChildrenForParent(
  parentLinkId: string,
  keepUrlIds: string[],
  options?: QueryOptions,
): Promise<string[]> {
  validateUUID(parentLinkId)
  keepUrlIds.forEach(validateUUID)

  const { rows } = await write<{ referral_program_topic_id: string }>(
    sql`/* reconcileChildrenForParent */
      -- no-mistakes-disable-next-line postgres-bounded-statements -- The active-parent index scopes the unfurl reconciliation. Every child outside the latest URL set must be retired, including children from an earlier unfurl.
      UPDATE user_referral_program_links
      SET deleted_at = CURRENT_TIMESTAMP
      WHERE parent_link_id = ${parentLinkId}
        AND deleted_at IS NULL
        AND NOT (url_id = ANY(${keepUrlIds}::uuid[]))
      RETURNING referral_program_topic_id
    `,
    options,
  )
  return rows.map(row => row.referral_program_topic_id)
}
