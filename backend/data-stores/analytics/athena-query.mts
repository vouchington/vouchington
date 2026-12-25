import {
  AthenaQueryError,
  runAthenaQuery,
  type AthenaParameter,
  type RunAthenaQueryOptions,
} from '@vouchington/aws/athena'
import onError from '@modules/on-error'
import {
  getAthenaQueryExecution,
  getAthenaQueryResults,
  startAthenaQueryExecution,
  stopAthenaQueryExecution,
} from '@modules/aws/athena'

/** Iceberg tables live in this Glue/S3 Tables namespace. */
export const ANALYTICS_ATHENA_DATABASE = 'analytics'

type AthenaQueryOutcome<T> =
  | { status: 'ok'; rows: T[] }
  /** The workgroup or catalog is not configured (any task but a worker, or local dev). */
  | { status: 'not_configured' }

function getAthenaConfig(): { workgroup: string; catalog: string } | undefined {
  const workgroup = process.env.ANALYTICS_ATHENA_WORKGROUP?.trim()
  const catalog = process.env.ANALYTICS_ATHENA_CATALOG?.trim()
  return workgroup && catalog ? { workgroup, catalog } : undefined
}

/**
 * Runs one query on the analytics workgroup and returns typed rows. Reads only the worker
 * environment; callers on a task without Athena access get `not_configured` and no AWS call.
 */
export async function queryAthena<T = Record<string, unknown>>(
  sql: string,
  params: AthenaParameter[] = [],
  options: Pick<RunAthenaQueryOptions, 'deadlineMs' | 'skipResults'> = {},
): Promise<AthenaQueryOutcome<T>> {
  const config = getAthenaConfig()
  if (!config) return { status: 'not_configured' }

  try {
    const rows = await runAthenaQuery<T>({
      ...options,
      ...config,
      client: {
        startQueryExecution: startAthenaQueryExecution,
        getQueryExecution: getAthenaQueryExecution,
        getQueryResults: getAthenaQueryResults,
        stopQueryExecution: stopAthenaQueryExecution,
      },
      sql,
      params,
      database: ANALYTICS_ATHENA_DATABASE,
      onStopError: err => onError(err as Error),
    })
    return { status: 'ok', rows }
  } catch (err) {
    if (err instanceof AthenaQueryError) {
      // `onError` sends `extra` to Sentry; without it the report lacks Athena's reason.
      const { queryExecutionId, state, reason } = err
      Object.assign(err, { extra: { queryExecutionId, state, reason } })
    }
    throw err
  }
}
