import { getUserDeletionsWorkLimit } from './work-limits.mts'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { retryPostgresDeadlock } from '@data-stores/psql/retry-deadlock'
import sql from 'sql-template-strings'
import { purgeDeletedUserBallotPage } from './deleted-user-ballot-page.mts'
import { getNextUserDeletionPhase, type UserDeletionPhase } from './phases.mts'
import { createUserDeletionSuccessor } from './successor.mts'
import type { UserDeletionBatchResult, UserDeletionRequest } from './types.mts'

export function advanceUserDeletionAttempt(
  request: UserDeletionRequest,
  hasMore: boolean,
  delayMs = 0,
): Promise<UserDeletionBatchResult> {
  return retryPostgresDeadlock(() => advanceUserDeletionAttemptOnce(request, hasMore, delayMs))
}

async function advanceUserDeletionAttemptOnce(
  request: UserDeletionRequest,
  hasMore: boolean,
  delayMs: number,
): Promise<UserDeletionBatchResult> {
  await using query = await beginTransaction()
  const nextPhase = hasMore ? request.currentPhase : getNextUserDeletionPhase(request.currentPhase)
  if (nextPhase) {
    const successor = await createUserDeletionSuccessor(request, nextPhase, delayMs, query)
    await query.commit()
    return successor
  }

  // lock-reason: prevents: a superseded attempt purging audit rows during finalization; writer: deletion recovery.
  const { rowCount } = await query(sql`/* advanceUserDeletionAttempt:lock */
      SELECT id
      FROM user_deletion_requests
      WHERE id = ${request.id}
        AND processing_attempt_id = ${request.processingAttemptId}
        AND current_phase = ${request.currentPhase}
        AND processing_started_at IS NOT NULL
        AND completed_at IS NULL
      FOR UPDATE
    `)
  if (!rowCount) return null

  const result = await finalizeUserDeletionAttempt(request, query)
  await query.commit()
  return result
}

async function finalizeUserDeletionAttempt(
  request: UserDeletionRequest,
  query: TransactionQuery,
): Promise<UserDeletionBatchResult> {
  await lockUserRow(request.userId, query)
  const retryPhase = await getFinalizationRetryPhase(request, query)
  if (retryPhase) return createUserDeletionSuccessor(request, retryPhase, 0, query)
  if (
    !(await purgeCompletedUserDeletionAuditPage(request, query)) &&
    (await completeUserDeletion(request, query))
  )
    return null
  return createUserDeletionSuccessor(request, 'finalize', 0, query)
}

/**
 * Fenced writers take `FOR SHARE` on this row. Finalization also removes late ballots.
 */
async function lockUserRow(userId: string, query: TransactionQuery) {
  // lock-reason: prevents: finalizing deletion while user-owned writes are still committing; writer: finalizeUserDeletionAttempt vs active-user mutations
  await query(sql`/* advanceUserDeletionAttempt:lockUser */
    SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE
  `)
}

async function completeUserDeletion(
  request: UserDeletionRequest,
  query: TransactionQuery,
): Promise<boolean> {
  const completion = await query(sql`/* advanceUserDeletionAttempt:complete */
    UPDATE user_deletion_requests
    SET completed_at = CURRENT_TIMESTAMP,
        processing_started_at = NULL,
        prior_username = NULL
    WHERE id = ${request.id}
      AND processing_attempt_id = ${request.processingAttemptId}
      AND NOT EXISTS (
        SELECT 1 FROM user_deletion_external_works
        WHERE request_id = ${request.id} AND completed_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM user_deletion_relation_impacts
        WHERE request_id = ${request.id} AND recomputed_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM user_deletion_external_works
        WHERE request_id = ${request.id}
          AND completed_at IS NOT NULL
          AND work_key IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM user_deletion_relation_impacts
        WHERE request_id = ${request.id} AND recomputed_at IS NOT NULL
      )
      AND NOT fn_user_deletion_has_remaining_owned_data(${request.userId})
    RETURNING id
  `)
  if ((completion.rowCount ?? 0) === 0) return false

  return true
}

async function getFinalizationRetryPhase(
  request: UserDeletionRequest,
  query: TransactionQuery,
): Promise<UserDeletionPhase | null> {
  const USER_DELETION_BATCH_SIZE = getUserDeletionsWorkLimit('batch_size')
  const receipts = await query(sql`/* advanceUserDeletionAttempt:purgeLateBlueskyFollowReceipts */
    DELETE FROM bluesky_follow_records WHERE (follower_user_id, followee_user_id) IN (
      SELECT follower_user_id, followee_user_id FROM bluesky_follow_records
      WHERE follower_user_id = ${request.userId} OR followee_user_id = ${request.userId}
      ORDER BY follower_user_id, followee_user_id LIMIT ${USER_DELETION_BATCH_SIZE}
    )
  `)
  if ((receipts.rowCount ?? 0) > 0) return 'finalize'

  // A ballot that commits after the votes phase would otherwise fail this check on every retry
  // until the global sweep reaches the user. Ballots are append-only and never fenced.
  const ballots = await purgeDeletedUserBallotPage(
    query,
    request.userId,
    getUserDeletionsWorkLimit('straggler_ballot_batch_size'),
  )
  if (ballots > 0) return 'finalize'

  const {
    rows: [remaining],
  } = await query<{
    can_complete: boolean
    has_export_work: boolean
  }>(sql`/* advanceUserDeletionAttempt:canComplete */
    SELECT NOT EXISTS (
      SELECT 1 FROM user_deletion_external_works
      WHERE request_id = ${request.id} AND completed_at IS NULL
    )
      AND NOT EXISTS (
        SELECT 1 FROM user_deletion_relation_impacts
        WHERE request_id = ${request.id} AND recomputed_at IS NULL
      )
      AND NOT fn_user_deletion_has_remaining_owned_data(${request.userId}, FALSE) AS can_complete,
      fn_user_deletion_has_export_work(${request.userId}) AS has_export_work
  `)
  // A split can move attempts outside the account-data batch's in-flight partition scan.
  if (remaining?.has_export_work) return 'account-data'
  return remaining?.can_complete ? null : 'finalize'
}

async function purgeCompletedUserDeletionAuditPage(
  request: UserDeletionRequest,
  query: TransactionQuery,
): Promise<boolean> {
  const USER_DELETION_BATCH_SIZE = getUserDeletionsWorkLimit('batch_size')
  const redacted = await query(sql`/* advanceUserDeletionAttempt:redactExternalWorkKeys */
    UPDATE user_deletion_external_works
    SET work_key = NULL
    WHERE id IN (
      SELECT id FROM user_deletion_external_works
      WHERE request_id = ${request.id}
        AND completed_at IS NOT NULL
        AND work_key IS NOT NULL
      ORDER BY id
      LIMIT ${USER_DELETION_BATCH_SIZE}
    )
  `)
  if ((redacted.rowCount ?? 0) > 0) return true

  const impacts = await query(sql`/* advanceUserDeletionAttempt:purgeRelationImpacts */
    DELETE FROM user_deletion_relation_impacts
    WHERE id IN (
      SELECT id FROM user_deletion_relation_impacts
      WHERE request_id = ${request.id} AND recomputed_at IS NOT NULL
      ORDER BY id
      LIMIT ${USER_DELETION_BATCH_SIZE}
    )
  `)
  return (impacts.rowCount ?? 0) > 0
}
