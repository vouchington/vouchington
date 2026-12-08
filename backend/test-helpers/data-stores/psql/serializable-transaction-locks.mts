import { beginBoundedTransaction, beginTransaction } from '@data-stores/psql/setup'

type TestTransaction = Awaited<ReturnType<typeof beginTransaction>>

export type TransactionPlannerState = {
  enableSeqscan: string
  planCacheMode: string
  userSireadLockTypes: string[]
}

/** Reads one user by id, then reports the planner settings and the SIREAD locks the read took. */
async function readPlannerState(
  transaction: TestTransaction,
  userId: string,
): Promise<TransactionPlannerState> {
  await transaction('/* readSerializableTestUser */ SELECT id FROM users WHERE id = $1', [userId])
  const { rows } = await transaction<TransactionPlannerState>(
    `/* readTransactionPlannerState */
    SELECT current_setting('enable_seqscan') AS "enableSeqscan",
      current_setting('plan_cache_mode') AS "planCacheMode",
      COALESCE((
        SELECT array_agg(DISTINCT lock.locktype ORDER BY lock.locktype)
        FROM pg_locks lock
        WHERE lock.pid = pg_backend_pid() AND lock.mode = 'SIReadLock'
          AND lock.relation = 'users'::regclass
      ), '{}') AS "userSireadLockTypes"`,
  )
  await transaction.rollback()
  return rows[0]!
}

export async function readTransactionPlannerState(
  kind: 'serializable' | 'bounded serializable' | 'read committed',
  userId: string,
): Promise<TransactionPlannerState> {
  await using transaction =
    kind === 'bounded serializable'
      ? await beginBoundedTransaction({
          connectionTimeoutMs: 5_000,
          statementTimeoutMs: 5_000,
          isolationLevel: 'serializable',
        })
      : await beginTransaction({ serializable: kind === 'serializable' })
  return await readPlannerState(transaction, userId)
}
