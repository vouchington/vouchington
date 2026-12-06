import { beginTransaction } from '@data-stores/psql'
import { cleanupPartitions } from '@data-stores/psql/migration-runner/monthly-partitions'
import { guardAndRetireMonthlyPartition } from '@data-stores/psql/migration-runner/guard-and-retire-monthly-partition'
import type {
  PartitionCleanupPage,
  PartitionDropOutcome,
} from '@data-stores/psql/migration-runner/monthly-partition-candidates'

const MAX_SCHEDULER_PASSES = 5

function isLockContention(outcome: PartitionDropOutcome): boolean {
  return outcome.outcome === 'refused' && outcome.reason === 'lock-contention'
}

async function runWithSchedulerPasses<T>(
  attempt: () => Promise<T>,
  contended: (result: T) => boolean,
  beforeRetry: (() => void) | undefined,
): Promise<T> {
  for (let pass = 1; ; pass += 1) {
    const result = await attempt()
    if (!contended(result) || pass >= MAX_SCHEDULER_PASSES) return result
    beforeRetry?.()
  }
}

/**
 * Production retires a partition under ACCESS EXCLUSIVE and NOWAIT locks and refuses one that
 * loses a lock to another session (`lock-contention`), leaving it for the next scheduled monthly
 * pass. The test database is shared by every parallel test and any writer to the parent or a
 * shared referenced table can cause that refusal, so each helper models the next scheduled pass:
 * only a `lock-contention` refusal starts another attempt, up to a small bound, and a refused
 * attempt rolled back with no effect. Any other outcome is returned at once for the caller to
 * assert; a partition still contended at the bound is returned as that refusal and fails there.
 * `beforeRetry` runs before each further attempt, for callers that record the attempts.
 */
export function retirePartitionWithSchedulerPasses(
  attempt: () => Promise<PartitionDropOutcome>,
  beforeRetry?: () => void,
): Promise<PartitionDropOutcome> {
  return runWithSchedulerPasses(attempt, isLockContention, beforeRetry)
}

/** Same scheduler-pass model for a cleanup page: a contended outcome in the page runs it again. */
export function cleanupPartitionsWithSchedulerPasses(
  referenceDate: Date,
  options: Parameters<typeof cleanupPartitions>[1],
  beforeRetry?: () => void,
): Promise<PartitionCleanupPage> {
  return runWithSchedulerPasses(
    () => cleanupPartitions(referenceDate, options),
    page => page.outcomes.some(isLockContention),
    beforeRetry,
  )
}

/**
 * Same scheduler-pass model for code that calls the guarded retirement directly. That function
 * lets a NOWAIT lock loss (SQLSTATE 55P03) propagate; `retireMonthlyPartitionCandidate` is what
 * turns it into the `lock-contention` refusal. Only that error starts another attempt, each on a
 * fresh rolled-back transaction, up to the bound; any other error, and a 55P03 still raised at
 * the bound, reaches the caller to assert.
 */
export async function retryOnLockLoss<T>(
  attempt: () => Promise<T>,
  beforeRetry?: () => void,
): Promise<T> {
  for (let pass = 1; ; pass += 1) {
    try {
      return await attempt()
    } catch (err) {
      const lockLost = err instanceof Error && 'code' in err && err.code === '55P03'
      if (!lockLost || pass >= MAX_SCHEDULER_PASSES) throw err
      beforeRetry?.()
    }
  }
}

/**
 * One guarded retirement in its own transaction, committed on success, modelling a scheduler pass
 * that calls `guardAndRetireMonthlyPartition` directly. `rewrite` changes each statement the
 * transaction runs, to stand in for a trigger or default. A lost NOWAIT lock starts a fresh pass;
 * see `retryOnLockLoss`.
 */
export function retireOnceWithSchedulerPasses(
  candidate: Parameters<typeof guardAndRetireMonthlyPartition>[1],
  policy: Parameters<typeof guardAndRetireMonthlyPartition>[2],
  referenceDate: Date,
  rewrite: (sql: string) => string = sql => sql,
) {
  return retryOnLockLoss(async () => {
    await using transaction = await beginTransaction()
    const rewriting = ((sql: string, params?: unknown[]) =>
      transaction(rewrite(sql), params)) as typeof transaction
    const outcome = await guardAndRetireMonthlyPartition(
      rewriting,
      candidate,
      policy,
      referenceDate,
      1,
      10,
    )
    await transaction.commit()
    return outcome
  })
}
