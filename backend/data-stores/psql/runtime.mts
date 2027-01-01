import type {
  PoolClient,
  QueryExecutor,
  QueryMethod,
  TransactionQuery,
  WriteQueryMethod,
} from './types.mts'
import { Pool } from 'pg'
import onError from '@modules/on-error'
import { recordRequestQueryTiming } from '@modules/utils/request-context'
import {
  createBoundedCursorApi,
  createPsql,
  resolveCursorOptionsFromQueryOptions,
  type Psql,
} from '@vouchington/postgres'
import { resolveDatabaseConnectionString } from './connection-string-env.mts'
import { withLibpqCompat } from './connection-string-utils.mts'
import {
  admissionLeaseMax,
  getPsqlPoolConfiguration,
  getPsqlPoolEnvironment,
} from './pool-config.mts'
import { primaryReadScope } from './primary-read-scope.mts'
import { startPoolStatsTelemetry } from './pool-stats-telemetry.mts'
import { captureQuery, runWithSingleQueryCapture } from './query-capture.mts'
import { recordQueryTiming } from './query-timing.mts'
import { assertNotCrossWorktreeConnection } from './worktree-guard.mts'
import { normalizeTopicReferenceQuery } from './topic-reference-errors.mts'

export const databaseName = 'voucha'
const connectionString = withLibpqCompat(resolveDatabaseConnectionString())
assertNotCrossWorktreeConnection(connectionString)
const readConnectionString = withLibpqCompat(process.env.READ_DATABASE_URL || connectionString)
assertNotCrossWorktreeConnection(readConnectionString)

const poolEnvironment = getPsqlPoolEnvironment()
const poolConfiguration = getPsqlPoolConfiguration(poolEnvironment)
const vouchaMigrationExtensions = [
  'vector',
  'pgcrypto',
  'pg_trgm',
  'pg_stat_statements',
  'unaccent',
  'btree_gist',
] as const

export const psql: Omit<Psql, 'query' | 'read' | 'write'> & {
  query: QueryMethod
  read: QueryMethod
  write: QueryMethod
} = createPsql({
  env: poolEnvironment,
  connectionString,
  readConnectionString,
  // Planning our large reads takes longer than running them, so each read connection plans a named
  // statement once.
  readPlanCacheMode: 'force_generic_plan',
  databaseName,
  errorHandler: onError,
  onQueryTiming: timing => {
    // durationMs includes the pool checkout wait for pool queries, not for a borrowed client.
    recordRequestQueryTiming(timing.annotation, timing.durationMs)
    recordQueryTiming(timing)
  },
  onBeforeQuery: captureQuery,
  vector: true,
  migrationExtensions: vouchaMigrationExtensions,
})
export const writePool = psql.writePool
export const advisoryLockPool = psql.advisoryLockPool
export const readPool = psql.readPool
// Long-running job serialization must not occupy the advisory pool used by nested vote locks.
export const jobSerializationPool = new Pool({
  ...poolConfiguration.common,
  connectionString,
  max: poolConfiguration.advisoryLockMax,
})
jobSerializationPool.on('error', onError)
// Admission holds a writer while checking committed lease state. Keep these short,
// independent updates off the writer pool so saturated admissions cannot wait on themselves.
const admissionLeasePool = new Pool({
  ...poolConfiguration.common,
  connectionString,
  max: admissionLeaseMax,
})
admissionLeasePool.on('error', onError)

// Retention holds a writer while validating successor eligibility against committed state.
// A single independent primary connection keeps this bounded scan off the occupied pool.
const successionPool = new Pool({
  ...poolConfiguration.common,
  connectionString,
  max: 1,
})
successionPool.on('error', onError)

const runtimeQuery = normalizeTopicReferenceQuery(psql.query)
const runtimeRead = normalizeTopicReferenceQuery(psql.read)
const runtimeWrite = normalizeTopicReferenceQuery(psql.write)
/** Keep a staff reconciliation request on the writer through all nested service reads. */
export function withPrimaryReads<T>(callback: () => Promise<T>): Promise<T> {
  return primaryReadScope.run(true, callback)
}
export const query: QueryMethod = (input, valuesOrOptions, options) =>
  runWithSingleQueryCapture(() => runtimeQuery(input, valuesOrOptions, options))
export const read: QueryMethod = (input, valuesOrOptions, options) =>
  runWithSingleQueryCapture(() =>
    primaryReadScope.getStore()
      ? runtimeWrite(input, valuesOrOptions, options)
      : runtimeRead(input, valuesOrOptions, options),
  )
export const write: WriteQueryMethod = (input, valuesOrOptions, options) =>
  runWithSingleQueryCapture(async () => {
    if (options?.retryCheckout !== false) return runtimeWrite(input, valuesOrOptions, options)
    const boundOptions =
      valuesOrOptions && ('client' in valuesOrOptions || 'query' in valuesOrOptions)
        ? valuesOrOptions
        : undefined
    const queryOptions = { ...boundOptions, ...options }
    if (queryOptions.client || queryOptions.query) {
      return runtimeWrite(input, valuesOrOptions, options)
    }

    // The executor skips its pool checkout retries when it receives a borrowed client.
    const client = await writePool.connect()
    try {
      return await runtimeWrite(input, valuesOrOptions, { ...queryOptions, client })
    } finally {
      client.release()
    }
  })

export const readCommittedSuccessors: QueryExecutor = (input, values) =>
  write(input, values, { client: successionPool })

export const writeAdmissionLease: QueryExecutor = (input, values) =>
  write(input, values, { client: admissionLeasePool })

type BoundedCursorApi = ReturnType<typeof createBoundedCursorApi>
export const createAsyncGeneratorFromCursor: BoundedCursorApi['createAsyncGeneratorFromCursor'] =
  createBoundedCursorApi(psql).createAsyncGeneratorFromCursor
export { resolveCursorOptionsFromQueryOptions }
export const close: Psql['close'] = async () => {
  await Promise.all([
    psql.close(),
    jobSerializationPool.end(),
    admissionLeasePool.end(),
    successionPool.end(),
  ])
}

// Created when this module loads; the sampler no-ops while analytics is disabled.
startPoolStatsTelemetry({
  'retention-succession': { pool: successionPool, max: 1 },
  'admission-lease': { pool: admissionLeasePool, max: admissionLeaseMax },
  write: { pool: psql.writePool, max: poolConfiguration.writeMax },
  read: { pool: psql.readPool, max: poolConfiguration.readMax },
  'advisory-lock': { pool: psql.advisoryLockPool, max: poolConfiguration.advisoryLockMax },
  'job-serialization': { pool: jobSerializationPool, max: poolConfiguration.advisoryLockMax },
})

export { Pool }

export function getTransactionClient(transaction: TransactionQuery): PoolClient {
  return transaction.client
}
