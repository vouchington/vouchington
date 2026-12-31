import type pg from 'pg'
import sql from 'sql-template-strings'
import { primaryReadScope } from './primary-read-scope.mts'
import { readPool, writePool } from './runtime.mts'
import {
  isTransactionQuery,
  runInSettingsSavepoint,
  runInSettingsTransaction,
} from './transaction-local-settings.mts'
import type {
  QueryExecutor,
  QueryInput,
  QueryOptions,
  QueryValues,
  TransactionQuery,
} from './types.mts'

async function runWithGenericPlan<Row extends pg.QueryResultRow>(
  transaction: TransactionQuery,
  input: QueryInput,
  values: QueryValues,
) {
  await transaction(sql`/* withGenericPlan */
    SELECT set_config('plan_cache_mode', 'force_generic_plan', true)`)
  return transaction<Row>(input, values)
}

function genericPlanExecutor(options: QueryOptions): QueryExecutor | undefined {
  const { query: callerQuery, client, readOnly } = options
  if (callerQuery) {
    // A bare executor has no known connection to set the mode on, so it runs the statement as is.
    if (!isTransactionQuery(callerQuery)) return callerQuery
    return <Row extends pg.QueryResultRow>(input: QueryInput, values?: QueryValues) =>
      runInSettingsSavepoint(
        callerQuery,
        {
          open: sql`/* withGenericPlanSavepoint */ SAVEPOINT generic_plan_settings`,
          rollback: sql`/* withGenericPlanRestore */ ROLLBACK TO SAVEPOINT generic_plan_settings`,
          release: sql`/* withGenericPlanRelease */ RELEASE SAVEPOINT generic_plan_settings`,
        },
        () => runWithGenericPlan<Row>(callerQuery, input, values),
      )
  }
  // A borrowed client may or may not be in a transaction, so it keeps its own plan mode.
  if (client && 'release' in client) return undefined
  return <Row extends pg.QueryResultRow>(input: QueryInput, values?: QueryValues) =>
    runInSettingsTransaction(
      // Chosen when the statement runs, so a `withPrimaryReads` scope still applies.
      client ?? (readOnly === false || primaryReadScope.getStore() ? writePool : readPool),
      transaction => runWithGenericPlan<Row>(transaction, input, values),
    )
}

/**
 * Query options that run one `read()` statement with `plan_cache_mode = 'force_generic_plan'`, so a
 * connection plans the named statement once and then reuses that plan instead of replanning on
 * every call. It costs three extra round trips (`BEGIN`, `set_config`, `COMMIT`), so use it only
 * where planning dominates and the generic plan executes no worse than the custom one.
 *
 * The mode is transaction-local: a short transaction on the pool `read()` would have used, or a
 * rolled-back savepoint on a caller's `TransactionQuery`.
 */
export function withGenericPlan(options: QueryOptions = {}): QueryOptions {
  return { ...options, query: genericPlanExecutor(options) }
}
