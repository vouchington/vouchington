import { assertSafeSqlIdentifier } from '@vouchington/postgres/partitions'
import { beginTransaction } from '@data-stores/psql'
import { resolvePartitionDropPolicy } from '@data-stores/psql/config-driven/utils/resolve-partition-drop-policies'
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

/** Every table a retirement of `partition` may take a NOWAIT lock on. */
function retirementLockedTables(table: string, partition: string): string[] {
  const references = resolvePartitionDropPolicy(table)?.retirementReferenceTables ?? []
  return [...references, table, partition, 'user_legal_preservation_holds']
}

function contendedTables(outcomes: readonly PartitionDropOutcome[]): string[] {
  return outcomes.flatMap(outcome =>
    isLockContention(outcome) ? retirementLockedTables(outcome.table, outcome.partition) : [],
  )
}

/**
 * Stands in for the time between scheduled passes. CI's PostgreSQL autoanalyzes every changed
 * table each second (`autovacuum_naptime=1s`, analyze threshold 0), and ANALYZE holds SHARE UPDATE
 * EXCLUSIVE for its whole run, so back-to-back NOWAIT attempts can all land inside one ANALYZE of a
 * table the test just wrote. Requesting SHARE UPDATE EXCLUSIVE waits for that maintenance to end
 * (PostgreSQL also cancels an autovacuum that blocks it after `deadlock_timeout`) without
 * conflicting with ordinary readers and writers. The transaction rolls back and changes nothing.
 */
async function waitForTableMaintenance(tables: readonly string[]): Promise<void> {
  const list = [...new Set(tables)].map(assertSafeSqlIdentifier).join(', ')
  await using transaction = await beginTransaction()
  await transaction(
    "/* partitionRetirementPasses:maintenanceBudget */ SELECT set_config('lock_timeout', '3s', true)",
  )
  await transaction(
    `/* partitionRetirementPasses:awaitMaintenance */ LOCK TABLE ${list} IN SHARE UPDATE EXCLUSIVE MODE`,
  )
}

async function runWithSchedulerPasses<T>(
  attempt: () => Promise<T>,
  contended: (result: T) => readonly string[],
  beforeRetry: (() => void) | undefined,
): Promise<T> {
  for (let pass = 1; ; pass += 1) {
    const result = await attempt()
    const tables = contended(result)
    if (tables.length === 0 || pass >= MAX_SCHEDULER_PASSES) return result
    await waitForTableMaintenance(tables)
    beforeRetry?.()
  }
}

/**
 * Production retires a partition under ACCESS EXCLUSIVE and NOWAIT locks and refuses one that
 * loses a lock to another session (`lock-contention`), leaving it for the next scheduled monthly
 * pass. The test database is shared by every parallel test and its table maintenance, and any
 * session on the parent or a shared referenced table can cause that refusal, so each helper models
 * the next scheduled pass: only a `lock-contention` refusal starts another attempt, after waiting
 * out table maintenance on the locked tables (`waitForTableMaintenance`), up to a small bound, and
 * a refused attempt rolled back with no effect. Any other outcome is returned at once for the caller to
 * assert; a partition still contended at the bound is returned as that refusal and fails there.
 * `beforeRetry` runs before each further attempt, for callers that record the attempts.
 */
export function retirePartitionWithSchedulerPasses(
  attempt: () => Promise<PartitionDropOutcome>,
  beforeRetry?: () => void,
): Promise<PartitionDropOutcome> {
  return runWithSchedulerPasses(attempt, outcome => contendedTables([outcome]), beforeRetry)
}

/** Same scheduler-pass model for a cleanup page: a contended outcome in the page runs it again. */
export function cleanupPartitionsWithSchedulerPasses(
  referenceDate: Date,
  options: Parameters<typeof cleanupPartitions>[1],
  beforeRetry?: () => void,
): Promise<PartitionCleanupPage> {
  return runWithSchedulerPasses(
    () => cleanupPartitions(referenceDate, options),
    page => contendedTables(page.outcomes),
    beforeRetry,
  )
}

/**
 * Same scheduler-pass model for code that calls the guarded retirement directly. That function
 * lets a NOWAIT lock loss (SQLSTATE 55P03) propagate; `retireMonthlyPartitionCandidate` is what
 * turns it into the `lock-contention` refusal. Only that error starts another attempt, each on a
 * fresh rolled-back transaction after `beforeRetry` resolves (`retireOnceWithSchedulerPasses`
 * waits out table maintenance there), up to the bound; any other error, and a 55P03 still raised at
 * the bound, reaches the caller to assert.
 */
export async function retryOnLockLoss<T>(
  attempt: () => Promise<T>,
  beforeRetry?: () => Promise<void> | void,
): Promise<T> {
  for (let pass = 1; ; pass += 1) {
    try {
      return await attempt()
    } catch (err) {
      const lockLost = err instanceof Error && 'code' in err && err.code === '55P03'
      if (!lockLost || pass >= MAX_SCHEDULER_PASSES) throw err
      await beforeRetry?.()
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
  const lockedTables = retirementLockedTables(candidate.table, candidate.partition)
  return retryOnLockLoss(
    async () => {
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
    },
    () => waitForTableMaintenance(lockedTables),
  )
}
