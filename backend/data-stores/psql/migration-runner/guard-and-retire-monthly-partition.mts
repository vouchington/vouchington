import {
  assertSafeSqlIdentifier,
  parseMonthlyPartitionName,
  retireMonthlyPartition,
} from '@vouchington/postgres/partitions'
import {
  AI_USAGE_RECORDS,
  type PartitionDropPolicy,
} from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import {
  assertAiUsageRetirementBounds,
  getAiUsageReplayRefusal,
  prepareAiUsagePartitionRetirement,
} from './ai-usage-partition-retirement.mts'
import { applyRetirementLockBudget } from './apply-retirement-lock-budget.mts'
import { beforeRetireMonthlyPartition } from './before-retire-monthly-partition.mts'
import { rebuildHeldMonthlyPartition } from './rebuild-held-monthly-partition.mts'
import { clearBoundedFeedbackReferences } from './feedback-reference-retirement.mts'
import {
  canRebuildHeldPartition,
  inFlightSources,
  unprotectedRowProbeSql,
} from './held-row-sources.mts'
import {
  lockMonthlyPartitionParent,
  lockRetirementReferenceTables,
} from './lock-monthly-partition-parent.mts'
import {
  getPartitionDropRefusal,
  type PartitionDropCandidate,
  type PartitionDropRefusal,
} from './partition-drop-guard.mts'

/** The caller owns the transaction and commits only after this guarded detach succeeds. */
export async function guardAndRetireMonthlyPartition(
  transaction: QueryExecutor,
  candidate: PartitionDropCandidate,
  policy: PartitionDropPolicy | undefined,
  referenceDate: Date,
  feedbackBatchSize: number,
  /** Most protected rows a held partition may carry into its rebuild; absent keeps it whole. */
  maxHeldRows?: number,
): Promise<PartitionDropRefusal | 'compacted' | 'held-rows-over-cap' | null> {
  const table = assertSafeSqlIdentifier(candidate.table)
  const partition = assertSafeSqlIdentifier(candidate.partition)
  if (table === AI_USAGE_RECORDS) {
    const refusal = await getAiUsageReplayRefusal(transaction, partition, referenceDate)
    if (refusal) {
      if (maxHeldRows === undefined || !policy) return refusal
      const { rows } = await transaction(
        unprotectedRowProbeSql(partition, inFlightSources(policy, referenceDate, candidate)),
      )
      if (rows.length === 0) return refusal
    }
    // Bound the entire lock window, including the fold, replay key writes, and replacement DDL.
    await transaction(
      "/* retireAiUsagePartition:transactionBudget */ SELECT set_config('transaction_timeout', '2s', true)",
    )
  }
  await applyRetirementLockBudget(transaction, policy?.retirementLockTimeoutMs)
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
  if (table === AI_USAGE_RECORDS) await assertAiUsageRetirementBounds(transaction, partition)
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
  if (
    (reason === 'legal-hold' || (candidate.table === AI_USAGE_RECORDS && reason === 'in-flight')) &&
    maxHeldRows !== undefined &&
    policy &&
    canRebuildHeldPartition(candidate.table, policy)
  ) {
    // Rows no hold protects must not outlive the retention window with the held ones.
    const rebuilt = await rebuildHeldMonthlyPartition(
      transaction,
      candidate,
      policy,
      referenceDate,
      maxHeldRows,
    )
    if (rebuilt) return rebuilt
  }
  if (reason) return reason
  if (candidate.table === 'post_clearance_changes') {
    const feedbackPending = await clearBoundedFeedbackReferences(
      transaction,
      candidate,
      feedbackBatchSize,
    )
    if (feedbackPending) return 'feedback-references-pending'
  }
  if (candidate.table === AI_USAGE_RECORDS)
    await prepareAiUsagePartitionRetirement(transaction, partition, referenceDate)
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
