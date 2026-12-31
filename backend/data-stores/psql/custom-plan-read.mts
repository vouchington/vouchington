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

async function runWithCustomPlan<Row extends pg.QueryResultRow>(
  transaction: TransactionQuery,
  input: QueryInput,
  values: QueryValues,
) {
  await transaction(sql`/* withCustomPlan */
    SELECT set_config('plan_cache_mode', 'force_custom_plan', true)`)
  return transaction<Row>(input, values)
}

function customPlanExecutor(options: QueryOptions): QueryExecutor | undefined {
  const { query: callerQuery, client } = options
  if (callerQuery) {
    // A bare executor has no known connection to set the mode on, so it runs the statement as is.
    if (!isTransactionQuery(callerQuery)) return callerQuery
    return <Row extends pg.QueryResultRow>(input: QueryInput, values?: QueryValues) =>
      runInSettingsSavepoint(
        callerQuery,
        {
          open: sql`/* withCustomPlanSavepoint */ SAVEPOINT custom_plan_settings`,
          rollback: sql`/* withCustomPlanRestore */ ROLLBACK TO SAVEPOINT custom_plan_settings`,
          release: sql`/* withCustomPlanRelease */ RELEASE SAVEPOINT custom_plan_settings`,
        },
        () => runWithCustomPlan<Row>(callerQuery, input, values),
      )
  }
  // A borrowed client may or may not be in a transaction, so it keeps its own plan mode.
  if (client && 'release' in client) return undefined
  return <Row extends pg.QueryResultRow>(input: QueryInput, values?: QueryValues) =>
    runInSettingsTransaction(client ?? readPool, transaction =>
      runWithCustomPlan<Row>(transaction, input, values),
    )
}

/**
 * Query options that opt one `read()` statement out of the read pool's
 * `plan_cache_mode = 'force_generic_plan'`, for a statement whose generic plan executes much worse
 * than the custom one. It costs three extra round trips (`BEGIN`, `set_config`, `COMMIT`).
 *
 * The mode is transaction-local: a short transaction on the read pool, or a rolled-back savepoint
 * on a caller's `TransactionQuery`. A read bound for the writer (`withPrimaryReads` or
 * `readOnly: false`) is returned unchanged, because writer connections keep PostgreSQL's default.
 */
export function withCustomPlan(options: QueryOptions = {}): QueryOptions {
  const { query, client, readOnly } = options
  const onWriter = readOnly === false || primaryReadScope.getStore() || client === writePool
  if (!query && onWriter) return options
  return { ...options, query: customPlanExecutor(options) }
}
