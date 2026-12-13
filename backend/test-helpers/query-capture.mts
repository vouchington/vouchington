import { read, type TransactionQuery, write } from '@data-stores/psql'
import {
  clearCapturedQueries,
  disableQueryCapture,
  getCapturedQueries,
} from './explain-analyze.mts'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'

export { enableQueryCapture } from './explain-analyze.mts'

export async function captureScopedTestQueries(
  run: () => Promise<unknown>,
): Promise<CapturedTestQuery[]> {
  const { queries } = await runWithCapturedQueries(run)
  return queries.map(query => ({
    text: query.text,
    values: [...query.values],
    timestamp: query.timestamp,
  }))
}

export type CapturedTestQuery = {
  text: string
  values: readonly unknown[]
  timestamp: number
}

export function stopTestQueryCapture(): CapturedTestQuery[] {
  const capturedQueries = getCapturedQueries()
  disableQueryCapture()
  clearCapturedQueries()
  return capturedQueries.map(query => ({
    ...query,
    values: [...query.values],
  }))
}

/**
 * Queries issued by `operation`. `backend-data-stores` shares one fork across files, and the
 * elections worker in that fork runs other tests' jobs while capture is on. Those jobs are a
 * different async context, so they stay out of this snapshot. A descendant still running from an
 * earlier capture writes into that capture's own buffer.
 */
export async function withCapturedTestQueries<Result>(
  operation: () => Promise<Result>,
): Promise<{ result: Result; queries: CapturedTestQuery[] }> {
  const { result, queries } = await runWithCapturedQueries(operation)
  return {
    result,
    queries: queries.map(query => ({
      text: query.text,
      values: [...query.values],
      timestamp: query.timestamp,
    })),
  }
}

/** Executes caller SQL, which must carry an operation annotation, while EXPLAIN capture is on. */
export function executeCapturedStatement(text: string): ReturnType<typeof write> {
  if (!text.includes('/* '))
    throw new Error('EXPLAIN capture statement needs an operation annotation')
  return write(text)
}

export function countCapturedQueriesByAnnotation(
  queries: CapturedTestQuery[],
  annotation: string,
): number {
  return queries.filter(query => query.text.includes(`/* ${annotation} */`)).length
}

export async function markExplainFixtureTransaction(query: TransactionQuery): Promise<string> {
  const { rows } = await query<{ xid: string }>(
    "/* markExplainFixtureTransaction */ SELECT set_config('voucha.explain_fixture', 'visible', true), pg_current_xact_id()::text AS xid",
  )
  return rows[0]!.xid
}

export async function readExplainFixtureTransactionStatus(xid: string) {
  const { rows } = await write<{ status: string | null }>(
    '/* readExplainFixtureTransactionStatus */ SELECT pg_xact_status($1::xid8) AS status',
    [xid],
  )
  return rows[0]?.status
}

export async function readExplainFixtureMarkers() {
  const statement =
    "/* readExplainFixtureMarkers */ SELECT nullif(current_setting('voucha.explain_fixture', true), '') AS value"
  const [reader, writer] = await Promise.all([
    read<{ value: string | null }>(statement),
    write<{ value: string | null }>(statement),
  ])
  return [reader.rows[0]?.value, writer.rows[0]?.value]
}
