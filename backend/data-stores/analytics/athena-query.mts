import { setTimeout as sleep } from 'node:timers/promises'
import onError from '@modules/on-error'
import {
  getAthenaQueryExecution,
  getAthenaQueryResults,
  startAthenaQueryExecution,
  stopAthenaQueryExecution,
} from '@modules/aws/athena'

type ColumnInfo = { Name?: string; Label?: string; Type?: string }
type Datum = { VarCharValue?: string }

/** Iceberg tables live in this Glue/S3 Tables namespace. */
export const ANALYTICS_ATHENA_DATABASE = 'analytics'

export const DEFAULT_ATHENA_DEADLINE_MS = 60_000
const DEFAULT_INITIAL_POLL_MS = 500
const DEFAULT_MAX_POLL_MS = 5_000
const POLL_BACKOFF_FACTOR = 1.5
const DEFAULT_MAX_ROWS = 5_000
const RESULTS_PAGE_SIZE = 1_000

/** A positional `?` value. Strings are sent as quoted SQL literals; numbers as-is. */
export type AthenaParameter = string | number

export type AthenaQueryOptions = {
  /** Total time to wait for the query, including polling, before it is stopped. */
  deadlineMs?: number
  initialPollMs?: number
  maxPollMs?: number
  /** Rows the caller accepts; a larger result throws instead of growing without bound. */
  maxRows?: number
  /** Mutations complete without a result set. */
  skipResults?: boolean
}

export type AthenaQueryOutcome<T> =
  | { status: 'ok'; rows: T[] }
  /** The workgroup or catalog is not configured (any task but a worker, or local dev). */
  | { status: 'not_configured' }

export class AthenaQueryError extends Error {
  override name: string = 'AthenaQueryError'
  readonly queryExecutionId: string | undefined
  readonly state: string | undefined
  readonly reason: string | undefined
  readonly extra: Record<string, unknown>
  constructor(message: string, queryExecutionId?: string, state?: string, reason?: string) {
    super(message)
    this.queryExecutionId = queryExecutionId
    this.state = state
    this.reason = reason
    this.extra = { queryExecutionId, state, reason }
  }
}

export class AthenaQueryTimeoutError extends AthenaQueryError {
  override name = 'AthenaQueryTimeoutError'
}

export function getAthenaConfig(
  env: NodeJS.ProcessEnv = process.env,
): { workgroup: string; catalog: string } | undefined {
  const workgroup = env.ANALYTICS_ATHENA_WORKGROUP?.trim()
  const catalog = env.ANALYTICS_ATHENA_CATALOG?.trim()
  return workgroup && catalog ? { workgroup, catalog } : undefined
}

/** Athena binds `?` parameters as SQL literal text, so a string needs its quotes escaped here. */
export function toAthenaParameter(value: AthenaParameter): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Athena parameter must be a finite number')
    return String(value)
  }
  return `'${value.replaceAll("'", "''")}'`
}

/**
 * Converts one Athena result cell by its column type. Athena returns every value as text:
 * integers and floats become numbers, everything else (date, varchar, uuid, ...) stays a string.
 */
export function convertAthenaValue(type: string, value: string | undefined) {
  if (value === undefined) return null
  switch (type) {
    case 'tinyint':
    case 'smallint':
    case 'integer':
    case 'bigint':
    case 'float':
    case 'real':
    case 'double':
    case 'decimal':
      return Number(value)
    case 'boolean':
      return value === 'true'
    default:
      return value
  }
}

function convertRow(columns: ColumnInfo[], data: Datum[] | undefined): Record<string, unknown> {
  return Object.fromEntries(
    columns.map((column, index) => [
      column.Label ?? column.Name ?? String(index),
      convertAthenaValue(column.Type ?? 'varchar', data?.[index]?.VarCharValue),
    ]),
  )
}

const TERMINAL_FAILURES = new Set(['FAILED', 'CANCELLED'])

/**
 * Runs one query on the analytics workgroup and returns typed rows. Reads only the worker
 * environment; callers on a task without Athena access get `not_configured` and no AWS call.
 */
export async function queryAthena<T = Record<string, unknown>>(
  sql: string,
  params: AthenaParameter[] = [],
  options: AthenaQueryOptions = {},
): Promise<AthenaQueryOutcome<T>> {
  const config = getAthenaConfig()
  if (!config) return { status: 'not_configured' }

  const deadline = Date.now() + (options.deadlineMs ?? DEFAULT_ATHENA_DEADLINE_MS)
  const maxPollMs = options.maxPollMs ?? DEFAULT_MAX_POLL_MS

  const started = await startAthenaQueryExecution({
    QueryString: sql,
    WorkGroup: config.workgroup,
    QueryExecutionContext: { Catalog: config.catalog, Database: ANALYTICS_ATHENA_DATABASE },
    ...(params.length > 0 ? { ExecutionParameters: params.map(toAthenaParameter) } : {}),
  })
  const queryExecutionId = started.QueryExecutionId
  if (!queryExecutionId) throw new AthenaQueryError('Athena did not return a query execution id')

  try {
    let pollMs = options.initialPollMs ?? DEFAULT_INITIAL_POLL_MS
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- each poll depends on the previous state.
      const { QueryExecution } = await getAthenaQueryExecution({
        QueryExecutionId: queryExecutionId,
      })
      const state = QueryExecution?.Status?.State
      if (state === 'SUCCEEDED') break
      if (state && TERMINAL_FAILURES.has(state)) {
        throw new AthenaQueryError(
          'Athena query failed',
          queryExecutionId,
          state,
          QueryExecution?.Status?.StateChangeReason,
        )
      }
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        throw new AthenaQueryTimeoutError('Athena query exceeded its deadline', queryExecutionId)
      }
      // oxlint-disable-next-line no-await-in-loop -- bounded backoff between polls.
      await sleep(Math.min(pollMs, remaining))
      pollMs = Math.min(maxPollMs, Math.ceil(pollMs * POLL_BACKOFF_FACTOR))
    }
  } catch (err) {
    // A FAILED or CANCELLED query has already stopped. Anything else (the deadline, or a poll that
    // threw) may leave the query running, where it keeps scanning and billing.
    const alreadyStopped =
      err instanceof AthenaQueryError && !(err instanceof AthenaQueryTimeoutError)
    if (!alreadyStopped) {
      // Stopping is best effort; the original error is what the caller needs to see.
      await stopAthenaQueryExecution({ QueryExecutionId: queryExecutionId }).catch(onError)
    }
    throw err
  }

  if (options.skipResults) return { status: 'ok', rows: [] }

  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS
  const rows: T[] = []
  let nextToken: string | undefined
  let columns: ColumnInfo[] = []
  let isFirstPage = true
  do {
    // oxlint-disable-next-line no-await-in-loop -- result pages are read in order.
    const page = await getAthenaQueryResults({
      QueryExecutionId: queryExecutionId,
      MaxResults: RESULTS_PAGE_SIZE,
      ...(nextToken ? { NextToken: nextToken } : {}),
    })
    if (isFirstPage) columns = page.ResultSet?.ResultSetMetadata?.ColumnInfo ?? []
    // For a SELECT, the first row of the first page repeats the column names.
    const pageRows = (page.ResultSet?.Rows ?? []).slice(isFirstPage ? 1 : 0)
    isFirstPage = false
    for (const row of pageRows) rows.push(convertRow(columns, row.Data) as T)
    if (rows.length > maxRows) {
      throw new AthenaQueryError(`Athena result exceeded ${maxRows} rows`, queryExecutionId)
    }
    nextToken = page.NextToken
  } while (nextToken)

  return { status: 'ok', rows }
}
