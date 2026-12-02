import {
  assertSafeSqlIdentifier,
  parseMonthlyPartitionName,
  retireMonthlyPartition,
} from '@vouchington/postgres/partitions'
import type { PartitionDropPolicy } from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import { beforeRetireMonthlyPartition } from './before-retire-monthly-partition.mts'
import { clearBoundedFeedbackReferences } from './feedback-reference-retirement.mts'
import { lockMonthlyPartitionParent } from './lock-monthly-partition-parent.mts'
import {
  getPartitionDropRefusal,
  type PartitionDropCandidate,
  type PartitionDropRefusal,
} from './partition-drop-guard.mts'

async function lockRetirementReferenceTables(
  transaction: QueryExecutor,
  referenceTables: readonly string[],
): Promise<void> {
  const key = referenceTables
    .map(referenceTable => assertSafeSqlIdentifier(referenceTable))
    .join(', ')
  switch (key) {
    case 'moderation_training_feedbacks, posts, retained_user_identities':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE moderation_training_feedbacks, posts, retained_user_identities IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'communities, community_post_reviews, retained_user_identities':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE communities, community_post_reviews, retained_user_identities IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'ai_usage_provider_response_keys, communities, posts, classifier_run_identities, ai_service_tiers, currencies':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE ai_usage_provider_response_keys, communities, posts, classifier_run_identities, ai_service_tiers, currencies IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'topics, users':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE topics, users IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'posts, users':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE posts, users IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'review_disputes, retained_user_identities':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE review_disputes, retained_user_identities IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    default:
      throw new Error(`Unsupported retirement reference table set: ${key}`)
  }
}

/** The caller owns the transaction and commits only after this guarded detach succeeds. */
export async function guardAndRetireMonthlyPartition(
  transaction: QueryExecutor,
  candidate: PartitionDropCandidate,
  policy: PartitionDropPolicy | undefined,
  referenceDate: Date,
  feedbackBatchSize: number,
): Promise<PartitionDropRefusal | null> {
  const table = assertSafeSqlIdentifier(candidate.table)
  const partition = assertSafeSqlIdentifier(candidate.partition)
  // Common case first: a child that still holds rows (for example protected replay usage) cannot be
  // retired, so decide that with an unlocked read before taking any lock on a hot parent table.
  if (policy?.mustBeEmpty) {
    const { rows } = await transaction(
      `/* cleanupPartitions:probeNonEmpty */ SELECT 1 FROM ${partition} LIMIT 1`,
    )
    if (rows.length > 0) return 'in-flight'
  }
  // Party writers update this generation before appending history. Fence them first so the
  // final hold probe cannot miss an already-held account newly joining a case.
  if (policy?.copyrightHistory) {
    await transaction(
      '/* cleanupPartitions:lockCopyrightParties */ LOCK TABLE copyright_notice_thread_party_generations IN SHARE MODE',
    )
  }
  // FK teardown during DETACH/DROP touches referenced tables. Acquire their final lock modes
  // without waiting, before holding the history parent, so a topic writer cannot invert the order.
  const retirementReferences = policy?.retirementReferenceTables ?? []
  if (retirementReferences.length > 0) {
    await lockRetirementReferenceTables(transaction, retirementReferences)
  }
  // A raw history writer can take the parent before validating its referenced rows. Once we
  // hold referenced-table locks, waiting for either history lock could deadlock with that writer.
  const useNowait = Boolean(policy?.retirementReferenceTables?.length)
  const historyLockNowait = useNowait ? ' NOWAIT' : ''
  // Ordinary DETACH needs ACCESS EXCLUSIVE on the parent, so take that final mode before the child
  // to avoid a lock-upgrade deadlock with concurrent readers and writers.
  await lockMonthlyPartitionParent(transaction, table, useNowait)
  await transaction(
    `/* cleanupPartitions:lockCandidate */ LOCK TABLE ${partition} IN ACCESS EXCLUSIVE MODE${historyLockNowait}`,
  )
  // Review-dispute retirement already locks retained identities, which every new account hold references.
  if (
    policy?.copyrightHistory ||
    (policy?.legalHoldAccountColumn && !policy.reviewDisputeHistory)
  ) {
    // Refuse immediately if a hold writer is active while we own the history locks.
    await transaction(
      '/* cleanupPartitions:lockHolds */ LOCK TABLE user_legal_preservation_holds IN SHARE MODE NOWAIT',
    )
  }
  // Recheck holds after locking the history so this transaction sees holds added since status was read.
  const reason = await getPartitionDropRefusal(transaction, candidate, policy, referenceDate)
  if (reason) return reason
  if (candidate.table === 'post_clearance_changes') {
    const feedbackPending = await clearBoundedFeedbackReferences(
      transaction,
      candidate,
      feedbackBatchSize,
    )
    if (feedbackPending) return 'feedback-references-pending'
  }
  const parsed = parseMonthlyPartitionName(candidate.partition)!
  await retireMonthlyPartition(
    transaction,
    {
      table: candidate.table,
      partitionName: candidate.partition,
      year: parsed.year,
      month: parsed.month,
      dropPriority: 0,
    },
    beforeRetireMonthlyPartition,
  )
  return null
}
