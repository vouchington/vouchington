import onError from '@modules/on-error'
import { createMonthlyPartitions as createPlatformMonthlyPartitions } from '@vouchington/postgres/partitions'
import { ALL_MONTHLY_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import { PARTITION_DROP_POLICIES } from '../config-driven/utils/partition-drop-policies.mts'
import {
  resolvePartitionDropPolicy,
  type MonthlyPartitionRetentionOverrides,
} from '../config-driven/utils/resolve-partition-drop-policies.mts'
import { beginTransaction, write } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import {
  createPostClearancePartitions,
  POST_CLEARANCE_CHANGES,
} from './create-post-clearance-partitions.mts'
import { guardAndRetireMonthlyPartition } from './guard-and-retire-monthly-partition.mts'
import {
  getPartitionDropAgeRefusal,
  type PartitionDropCandidate,
  type PartitionDropRefusal,
} from './partition-drop-guard.mts'
import {
  listAttachedMonthlyDropCandidate,
  listMonthlyDropCandidates,
  type PartitionCleanupCursor,
} from './monthly-partition-candidates.mts'

type PartitionDropOutcome = {
  table: string
  partition: string
  outcome: 'dropped' | 'compacted' | 'refused'
  reason?: PartitionDropRefusal | 'lock-contention' | 'retirement-error' | 'held-rows-over-cap'
  /** The configured cap a `held-rows-over-cap` refusal exceeded; raising it lets cleanup proceed. */
  maxHeldRows?: number
}

export type PartitionCleanupPage = {
  outcomes: PartitionDropOutcome[]
  hasMore: boolean
  nextCursor?: PartitionCleanupCursor
}

const DEFAULT_PARTITION_CLEANUP_LIMIT = 5

export async function createMonthlyPartitions(): Promise<void> {
  const clearance = ALL_MONTHLY_PARTITION_TABLES.find(
    table => table.table === POST_CLEARANCE_CHANGES,
  )
  const others = ALL_MONTHLY_PARTITION_TABLES.filter(
    table => table.table !== POST_CLEARANCE_CHANGES,
  )
  if (others.length > 0) await createPlatformMonthlyPartitions(write, { tables: others })
  if (clearance) await createPostClearancePartitions(clearance)
}

export async function cleanupPartitions(
  referenceDate: Date,
  options: {
    feedbackBatchSize: number
    limit?: number
    after?: PartitionCleanupCursor
    query?: QueryExecutor
    maxHeldRows?: number
    /** A fold knows its completed month, so its continuation checks only that attached child. */
    target?: { table: string; monthStart: Date }
  } & MonthlyPartitionRetentionOverrides,
): Promise<PartitionCleanupPage> {
  const retireOne = (candidate: PartitionDropCandidate) =>
    retireMonthlyPartitionCandidate(
      candidate,
      referenceDate,
      options.feedbackBatchSize,
      beginTransaction,
      options,
      options.maxHeldRows,
    )
  if (options.target) {
    const candidates = await listAttachedMonthlyDropCandidate(
      options.target.table,
      options.target.monthStart,
      options.query ?? write,
    )
    const outcomes = await retireMonthlyDropCandidates(
      candidates,
      referenceDate,
      options.feedbackBatchSize,
      retireOne,
    )
    return { outcomes, hasMore: false }
  }
  const page = await listMonthlyDropCandidates(
    options.query ?? write,
    options.limit ?? DEFAULT_PARTITION_CLEANUP_LIMIT,
    options.after,
  )
  const outcomes = await retireMonthlyDropCandidates(
    page.candidates,
    referenceDate,
    options.feedbackBatchSize,
    retireOne,
  )
  for (const outcome of outcomes) console.info('Partition cleanup:', outcome)
  return { outcomes, hasMore: page.hasMore, nextCursor: page.nextCursor }
}

/** One clearance partition per page bounds the feedback references cleared across candidates. */
export async function retireMonthlyDropCandidates(
  candidates: readonly PartitionDropCandidate[],
  referenceDate: Date,
  feedbackBatchSize: number,
  retireOne: (candidate: PartitionDropCandidate) => Promise<PartitionDropOutcome> = candidate =>
    retireMonthlyPartitionCandidate(candidate, referenceDate, feedbackBatchSize),
): Promise<PartitionDropOutcome[]> {
  let clearanceBatchUsed = false
  return retirePartitionsSequentially(candidates, async candidate => {
    const eligibleClearance =
      candidate.table === 'post_clearance_changes' &&
      !getPartitionDropAgeRefusal(
        candidate,
        PARTITION_DROP_POLICIES[candidate.table],
        referenceDate,
      )
    if (eligibleClearance && clearanceBatchUsed) {
      return {
        table: candidate.table,
        partition: candidate.partition,
        outcome: 'refused',
        reason: 'feedback-references-pending',
      }
    }
    const outcome = await retireOne(candidate)
    // An error may occur after the bounded update and roll back. Conservatively stop this page.
    if (
      eligibleClearance &&
      (outcome.outcome === 'dropped' ||
        outcome.outcome === 'compacted' ||
        outcome.reason === 'feedback-references-pending' ||
        outcome.reason === 'retirement-error')
    )
      clearanceBatchUsed = true
    return outcome
  })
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

/** Retire one discovered monthly child; callers may inspect a refusal without sweeping siblings. */
export async function retireMonthlyPartitionCandidate(
  candidate: PartitionDropCandidate,
  referenceDate: Date,
  feedbackBatchSize: number,
  begin: typeof beginTransaction = beginTransaction,
  retention?: MonthlyPartitionRetentionOverrides,
  maxHeldRows?: number,
): Promise<PartitionDropOutcome> {
  const base = { table: candidate.table, partition: candidate.partition }
  const policy = resolvePartitionDropPolicy(candidate.table, retention)
  const preflightReason = getPartitionDropAgeRefusal(candidate, policy, referenceDate)
  if (preflightReason) return { ...base, outcome: 'refused', reason: preflightReason }
  try {
    await using transaction = await begin()
    if (policy?.retirementLockTimeoutMs !== undefined) {
      // A membership writer can hold a referenced relation before appending its change.
      await transaction(
        `/* retireMonthlyPartition:lockBudget */ SELECT set_config('lock_timeout', $1, true)`,
        [`${policy.retirementLockTimeoutMs}ms`],
      )
    }
    const reason = await guardAndRetireMonthlyPartition(
      transaction,
      candidate,
      policy,
      referenceDate,
      feedbackBatchSize,
      maxHeldRows,
    )
    if (reason === 'compacted') {
      await transaction.commit()
      return { ...base, outcome: 'compacted' }
    }
    if (reason === 'held-rows-over-cap') return { ...base, outcome: 'refused', reason, maxHeldRows }
    if (reason) {
      if (reason === 'feedback-references-pending') await transaction.commit()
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
