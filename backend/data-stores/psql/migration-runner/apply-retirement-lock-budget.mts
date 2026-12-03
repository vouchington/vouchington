import type { QueryExecutor } from '../types.mts'

/** Bounds how long retirement waits on a relation a membership writer holds before appending. */
export async function applyRetirementLockBudget(
  transaction: QueryExecutor,
  lockTimeoutMs: number | undefined,
): Promise<void> {
  if (lockTimeoutMs === undefined) return
  await transaction(
    `/* retireMonthlyPartition:lockBudget */ SELECT set_config('lock_timeout', $1, true)`,
    [`${lockTimeoutMs}ms`],
  )
}
