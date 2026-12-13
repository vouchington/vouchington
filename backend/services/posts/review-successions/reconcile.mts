import { isDeepStrictEqual } from 'node:util'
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
import { planReviewSuccessionMutations, type ReviewSuccessionMutationPlan } from './plan.mts'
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
    const plan = await lockPagePlan(transaction, candidateIds, readPlan)
    const changedPostIds = await applyReviewSuccessionMutations(transaction, plan)
    return { changedPostIds, nextCursor }
  }
  if (query || client) return withTransactionOptions(options, run)
  await using transaction = await beginTransaction()
  const result = await run(transaction)
  await transaction.commit()
  return result
}

// A replacement winner may sort before a target already locked. Release partial locks before
// replanning the original bounded IDs, then acquire every replacement target in post order.
async function lockPagePlan(
  query: TransactionQuery,
  candidateIds: readonly string[],
  readPlan: () => Promise<ReviewSuccessionMutationPlan>,
) {
  async function lockAndValidate(targets: ReviewSuccessionMutationPlan) {
    if (!(await lockReviewSuccessionChanges(query, candidateIds, targets))) return false
    if (!targets.restorations.length) return true
    // An audience or topic edit can leave archive state unchanged. Recompute the ordered
    // winners with the shared eligibility filters in a fresh snapshot after locking.
    return isDeepStrictEqual(targets.restorations, (await readPlan()).restorations)
  }

  const plan = await readPlan()
  if (!plan.archives.length && !plan.restorations.length) return plan
  await query('/* reviewSuccessionPage:start */ SAVEPOINT review_succession_page')
  const matched = await lockAndValidate(plan)
  if (!matched)
    await query('/* reviewSuccessionPage:reset */ ROLLBACK TO SAVEPOINT review_succession_page')
  await query('/* reviewSuccessionPage:release */ RELEASE SAVEPOINT review_succession_page')
  if (matched) return plan

  const replacement = await readPlan()
  if (!replacement.archives.length && !replacement.restorations.length) return replacement
  if (!(await lockAndValidate(replacement))) {
    // A manual action may have finished all remaining work. Never advance the cursor past
    // an incomplete page or apply another plan without its locks.
    const remaining = await readPlan()
    if (remaining.archives.length || remaining.restorations.length)
      throw new Error('Review succession targets changed again during reconciliation')
    return remaining
  }
  return replacement
}
