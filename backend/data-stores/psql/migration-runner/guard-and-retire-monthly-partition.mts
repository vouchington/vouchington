import {
  assertSafeSqlIdentifier,
  parseMonthlyPartitionName,
  retireMonthlyPartition,
} from '@vouchington/postgres/partitions'
import type { PartitionDropPolicy } from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import { beforeRetireMonthlyPartition } from './before-retire-monthly-partition.mts'
import {
  isSupportedMonthlyPartitionParent,
  lockMonthlyPartitionParent,
  UnsupportedMonthlyPartitionLockError,
} from './lock-monthly-partition-parent.mts'
import {
  getPartitionDropRefusal,
  type PartitionDropCandidate,
  type PartitionDropRefusal,
} from './partition-drop-guard.mts'

export const DEFAULT_RETIREMENT_LOCK_TIMEOUT_MS = 2_000

/** The caller owns the transaction and commits only after this guarded detach succeeds. */
export async function guardAndRetireMonthlyPartition(
  transaction: QueryExecutor,
  candidate: PartitionDropCandidate,
  policy: PartitionDropPolicy | undefined,
  referenceDate: Date,
  lockTimeoutMs: number = DEFAULT_RETIREMENT_LOCK_TIMEOUT_MS,
): Promise<PartitionDropRefusal | null> {
  await lockMonthlyPartitionForRetirement(transaction, candidate, lockTimeoutMs)
  const reason = await getPartitionDropRefusal(transaction, candidate, policy, referenceDate)
  if (reason) return reason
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

async function lockParentAndChild(
  transaction: QueryExecutor,
  table: string,
  partition: string,
): Promise<void> {
  // Ordinary DETACH needs ACCESS EXCLUSIVE on the parent, so take that final mode before the child
  // to avoid a lock-upgrade deadlock with concurrent readers and writers.
  await lockMonthlyPartitionParent(transaction, table)
  await transaction(
    `/* cleanupPartitions:lockCandidate */ LOCK TABLE ${partition} IN ACCESS EXCLUSIVE MODE`,
  )
}

async function lockMonthlyPartitionForRetirement(
  transaction: QueryExecutor,
  candidate: PartitionDropCandidate,
  lockTimeoutMs: number,
): Promise<void> {
  if (!Number.isSafeInteger(lockTimeoutMs) || lockTimeoutMs < 1) {
    throw new RangeError('lockTimeoutMs must be a positive safe integer')
  }
  const table = assertSafeSqlIdentifier(candidate.table)
  const partition = assertSafeSqlIdentifier(candidate.partition)
  if (!isSupportedMonthlyPartitionParent(table)) {
    throw new UnsupportedMonthlyPartitionLockError(table)
  }
  await transaction(
    "/* cleanupPartitions:lockBudget */ SELECT set_config('lock_timeout', $1, true)",
    [`${lockTimeoutMs}ms`],
  )
  await lockParentAndChild(transaction, table, partition)
}
