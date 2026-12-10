import onError from '@modules/on-error'
import { createMonthlyPartitions as createPlatformMonthlyPartitions } from '@vouchington/postgres/partitions'
import { ALL_MONTHLY_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import { AI_USAGE_RECORDS } from '../config-driven/utils/partition-drop-policies.mts'
import {
  resolvePartitionDropPolicy,
  type MonthlyPartitionRetentionOverrides,
} from '../config-driven/utils/resolve-partition-drop-policies.mts'
import { beginTransaction, write } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import { observeAiUsageRetirementConnection } from './ai-usage-partition-retirement.mts'
import {
  canRetireMonthlyPartitionConcurrently,
  retireMonthlyPartitionConcurrently,
} from './concurrent-monthly-retirement.mts'
import { guardAndRetireMonthlyPartition } from './guard-and-retire-monthly-partition.mts'
import { getPartitionDropAgeRefusal, type PartitionDropCandidate } from './partition-drop-guard.mts'
import {
  listAttachedMonthlyDropCandidate,
  listMonthlyDropCandidates,
  type PartitionCleanupPage,
  type PartitionCleanupCursor,
  type PartitionDropOutcome,
} from './monthly-partition-candidates.mts'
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
    maxHeldRows?: number
    scheduledAiUsageRebuild?: boolean
    target?: { table: string; monthStart: Date }
  } & MonthlyPartitionRetentionOverrides,
): Promise<PartitionCleanupPage> {
  const retireOne = (candidate: PartitionDropCandidate) =>
    retireMonthlyPartitionCandidate(
      candidate,
      referenceDate,
      beginTransaction,
      options,
      candidate.table === AI_USAGE_RECORDS && options.scheduledAiUsageRebuild !== true
        ? undefined
        : options.maxHeldRows,
    )
  if (options.target) {
    const candidates = await listAttachedMonthlyDropCandidate(
      options.target.table,
      options.target.monthStart,
      options.query ?? write,
    )
    // no-mistakes-disable-next-line query-reached-per-item: an operator target selects a single attached child and retires it in its own transaction.
    const outcomes = await retirePartitionsSequentially(candidates, retireOne)
    return { outcomes, hasMore: false }
  }
  const page = await listMonthlyDropCandidates(
    options.query ?? write,
    options.limit ?? DEFAULT_PARTITION_CLEANUP_LIMIT,
    options.after,
  )
  // no-mistakes-disable-next-line query-reached-per-item: the bounded page retires children in dependency order with a separate commit or rollback for each child.
  const outcomes = await retirePartitionsSequentially(page.candidates, retireOne)
  for (const outcome of outcomes) console.info('Partition cleanup:', outcome)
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
  retention?: MonthlyPartitionRetentionOverrides,
  maxHeldRows?: number,
  query: QueryExecutor = write,
): Promise<PartitionDropOutcome> {
  const base = { table: candidate.table, partition: candidate.partition }
  const policy = resolvePartitionDropPolicy(candidate.table, retention)
  const preflightReason = getPartitionDropAgeRefusal(candidate, policy, referenceDate)
  if (preflightReason) return { ...base, outcome: 'refused', reason: preflightReason }
  try {
    if (canRetireMonthlyPartitionConcurrently(candidate.table, policy)) {
      await retireMonthlyPartitionConcurrently(query, candidate)
      return { ...base, outcome: 'dropped' }
    }
    const opened = await begin()
    if (candidate.table === AI_USAGE_RECORDS) observeAiUsageRetirementConnection(opened)
    await using transaction = opened
    const reason = await guardAndRetireMonthlyPartition(
      transaction,
      candidate,
      policy,
      referenceDate,
      maxHeldRows,
    )
    if (reason === 'compacted') {
      await transaction.commit()
      return { ...base, outcome: 'compacted' }
    }
    if (reason === 'held-rows-over-cap') return { ...base, outcome: 'refused', reason, maxHeldRows }
    if (reason) {
      return { ...base, outcome: 'refused', reason }
    }
    await transaction.commit()
    return { ...base, outcome: 'dropped' }
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === '55P03') {
      return { ...base, outcome: 'refused', reason: 'lock-contention' }
    }
    onError(new Error(`Failed to retire partition ${candidate.partition}`, { cause: err }))
    return { ...base, outcome: 'refused', reason: 'retirement-error' }
  }
}
