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
  return reconcileChildrenForParent(parentLinkId, [], options)
}

export async function softDeleteChildrenForUser(
  userId: string,
  options?: QueryOptions,
): Promise<void> {
  validateUUID(userId)

  const batchSize = getReferralLinkCleanupBatchSize()
  await retireChildPages(() =>
    write<{ has_candidates: boolean }>(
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
    ),
  )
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

  const batchSize = getReferralLinkCleanupBatchSize()
  return retireChildPages(() =>
    write<{ has_candidates: boolean; program_ids: string[] }>(
      sql`/* reconcileChildrenForParent */
        WITH page AS MATERIALIZED (
          SELECT id FROM user_referral_program_links
          WHERE parent_link_id = ${parentLinkId}
            AND deleted_at IS NULL
            AND NOT (url_id = ANY(${keepUrlIds}::uuid[]))
          ORDER BY id
          LIMIT ${batchSize}
        ), removed AS (
          UPDATE user_referral_program_links
          SET deleted_at = CURRENT_TIMESTAMP
          WHERE parent_link_id = ${parentLinkId}
            AND deleted_at IS NULL
            AND NOT (url_id = ANY(${keepUrlIds}::uuid[]))
            AND id IN (SELECT id FROM page)
          RETURNING referral_program_topic_id
        )
        SELECT EXISTS (SELECT 1 FROM page) AS has_candidates,
               ARRAY(SELECT referral_program_topic_id FROM removed) AS program_ids
      `,
      options,
    ),
  )
}

type RetirementPage = { has_candidates: boolean; program_ids?: string[] }

async function retireChildPages(
  retirePage: () => Promise<{ rows: RetirementPage[] }>,
): Promise<string[]> {
  const programIds: string[] = []
  /* oxlint-disable no-await-in-loop -- each page removes its candidates from the active set */
  for (;;) {
    // no-mistakes-disable-next-line query-reached-per-item: each iteration updates one bounded child-link page and the caller must finish cleanup before commit
    const { rows } = await retirePage()
    // Concurrent parent or user cleanup can win every selected row while later pages remain.
    const page = rows[0]
    if (!page?.has_candidates) return programIds
    if (page.program_ids) programIds.push(...page.program_ids)
  }
  /* oxlint-enable no-await-in-loop */
}
