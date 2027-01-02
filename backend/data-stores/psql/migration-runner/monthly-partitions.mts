import { isLockNotAvailable } from '@vouchington/postgres'
import onError from '@modules/on-error'
import { createMonthlyPartitions as createPlatformMonthlyPartitions } from '@vouchington/postgres/partitions'
import { ALL_MONTHLY_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import { PARTITION_DROP_POLICIES } from '../config-driven/utils/partition-drop-policies.mts'
import { beginTransaction, write } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import { guardAndRetireMonthlyPartition } from './guard-and-retire-monthly-partition.mts'
import {
  drainMonthlyPartitionReferences,
  hasPreDetachReferenceDrain,
  type DrainMonthlyPartitionReferencesOptions,
} from './drain-monthly-partition-references.mts'
import {
  getPartitionDropAgeRefusal,
  getPartitionDropRefusal,
  type PartitionDropCandidate,
} from './partition-drop-guard.mts'
import {
  listMonthlyDropCandidates,
  type PartitionCleanupPage,
  type PartitionCleanupCursor,
  type PartitionDropOutcome,
} from './monthly-partition-candidates.mts'
import { logger } from '@ts-shared/utils/logger'
const DEFAULT_PARTITION_CLEANUP_LIMIT = 5
export async function createMonthlyPartitions(): Promise<void> {
  await createPlatformMonthlyPartitions(write, { tables: ALL_MONTHLY_PARTITION_TABLES })
}
export async function cleanupPartitions(
  referenceDate: Date,
  options: {
    limit?: number
    after?: PartitionCleanupCursor
    query?: QueryExecutor
    drain?: DrainMonthlyPartitionReferencesOptions
  },
): Promise<PartitionCleanupPage> {
  const retireOne = (candidate: PartitionDropCandidate) =>
    retireMonthlyPartitionCandidate(candidate, referenceDate, beginTransaction, {
      query: options.query,
      drain: options.drain,
    })
  const page = await listMonthlyDropCandidates(
    options.query ?? write,
    options.limit ?? DEFAULT_PARTITION_CLEANUP_LIMIT,
    options.after,
  )
  // no-mistakes-disable-next-line query-reached-per-item: the bounded page retires children in dependency order with a separate commit or rollback for each child.
  const outcomes = await retirePartitionsSequentially(page.candidates, retireOne)
  for (const outcome of outcomes) logger.info('Partition cleanup', { ...outcome })
  return { outcomes, hasMore: page.hasMore, nextCursor: page.nextCursor }
}

/** Retire one child transaction at a time; the next child starts only after the last settles. */
export async function retirePartitionsSequentially(
  candidates: readonly PartitionDropCandidate[],
  retireOne: (candidate: PartitionDropCandidate) => Promise<PartitionDropOutcome>,
): Promise<PartitionDropOutcome[]> {
  return candidates.reduce(
    async (previous, candidate) => {
      const outcomes = await previous
      return [...outcomes, await retireOne(candidate)]
    },
    Promise.resolve([] as PartitionDropOutcome[]),
  )
}

export async function retireMonthlyPartitionCandidate(
  candidate: PartitionDropCandidate,
  referenceDate: Date,
  begin: typeof beginTransaction = beginTransaction,
  options: {
    query?: QueryExecutor
    drain?: DrainMonthlyPartitionReferencesOptions
    lockTimeoutMs?: number
  } = {},
): Promise<PartitionDropOutcome> {
  const base = { table: candidate.table, partition: candidate.partition }
  const policy = PARTITION_DROP_POLICIES[candidate.table]
  const preflightReason = getPartitionDropAgeRefusal(candidate, policy, referenceDate)
  if (preflightReason) return { ...base, outcome: 'refused', reason: preflightReason }
  try {
    if (hasPreDetachReferenceDrain(candidate.table)) {
      const unlockedQuery = options.query ?? write
      const preflightGuard = await getPartitionDropRefusal(
        unlockedQuery,
        candidate,
        policy,
        referenceDate,
      )
      if (preflightGuard) return { ...base, outcome: 'refused', reason: preflightGuard }
      const drained = await drainMonthlyPartitionReferences(unlockedQuery, candidate, options.drain)
      if (drained.pending) return { ...base, outcome: 'refused', reason: 'cleanup-pending' }
    }
    await using transaction = await begin()
    const reason = await guardAndRetireMonthlyPartition(
      transaction,
      candidate,
      policy,
      referenceDate,
      options.lockTimeoutMs,
    )
    if (reason) {
      return { ...base, outcome: 'refused', reason }
    }
    await transaction.commit()
    return { ...base, outcome: 'dropped' }
  } catch (err) {
    if (isLockNotAvailable(err)) {
      return { ...base, outcome: 'refused', reason: 'lock-contention' }
    }
    onError(new Error(`Failed to retire partition ${candidate.partition}`, { cause: err }))
    return { ...base, outcome: 'refused', reason: 'retirement-error' }
  }
}
