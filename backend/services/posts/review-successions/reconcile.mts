import { getPostsWorkLimit } from '@services/posts/work-limits'
import { beginTransaction, withTransactionOptions } from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import {
  listReviewSuccessionCandidates,
  listReviewSuccessionCandidateIds,
  lockReviewSuccessionChanges,
} from './candidates.mts'
import { listReviewSuccessionGroupPage } from './groups.mts'
import { applyReviewSuccessionMutations } from './mutations.mts'
import { planReviewSuccessionMutations } from './plan.mts'
import type { ReviewSuccessionReconciliationResult } from './types.mts'

type ReviewSuccessionReconciliationOptions = QueryOptions

/**
 * Converges one post's bounded exact-topic group page.
 */
export async function reconcileReviewSuccessionsForPostPage(
  postId: string,
  afterId: string | null = null,
  options: ReviewSuccessionReconciliationOptions = {},
): Promise<ReviewSuccessionReconciliationResult> {
  const limit = getPostsWorkLimit('review_succession_candidate_page_size')
  if (!isUUID(postId) || (afterId !== null && !isUUID(afterId)))
    throw new TypeError('Review succession post and cursor IDs must be UUIDs')
  const { query, client } = options
  const run = async (
    transaction: TransactionQuery,
  ): Promise<ReviewSuccessionReconciliationResult> => {
    const { groups, nextCursor } = await listReviewSuccessionGroupPage(
      transaction,
      postId,
      afterId,
      limit,
    )
    if (groups.length === 0) return { changedPostIds: [], nextCursor }
    const candidateIds = await listReviewSuccessionCandidateIds(transaction, groups, limit)
    if (candidateIds.length === 0) return { changedPostIds: [], nextCursor }
    const readPlan = async () =>
      planReviewSuccessionMutations(
        await listReviewSuccessionCandidates(transaction, groups, limit, candidateIds),
      )
    let plan = await readPlan()
    if (!plan.archives.length && !plan.restorations.length)
      return { changedPostIds: [], nextCursor }
    // Replan the same bounded page after a concurrent change. Keep the original IDs so a
    // newly exposed predecessor outside the page cannot displace another group's work.
    if (!(await lockReviewSuccessionChanges(transaction, candidateIds, plan)))
      plan = await readPlan()
    const changedPostIds = await applyReviewSuccessionMutations(transaction, plan)
    return { changedPostIds, nextCursor }
  }
  if (query || client) return withTransactionOptions(options, run)
  await using transaction = await beginTransaction()
  const result = await run(transaction)
  await transaction.commit()
  return result
}
