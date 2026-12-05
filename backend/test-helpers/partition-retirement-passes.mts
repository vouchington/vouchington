import { cleanupPartitions } from '@data-stores/psql/migration-runner/monthly-partitions'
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
