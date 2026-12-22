import { randomUUID } from 'node:crypto'
import { beginTransaction, Pool, type TransactionQuery, write } from '@data-stores/psql'
import type { ExplainPlanCacheMode } from '@vouchington/explain-plan'
import { explainAnalyze } from './explain-analyze.mts'
import type { CapturedTestQuery } from './query-capture.mts'

declare const planStatisticsRefreshBrand: unique symbol

// Branded so `explainCapturedTestQuery` rejects an inline `async () => {}` that satisfies
// `() => Promise<void>` without refreshing stats; only `definePlanStatisticsRefresh()` mints one.
export type PlanStatisticsRefresh = (() => Promise<void>) & {
  readonly [planStatisticsRefreshBrand]: true
}

export function definePlanStatisticsRefresh(refresh: () => Promise<void>): PlanStatisticsRefresh {
  return refresh as PlanStatisticsRefresh
}

export async function explainCapturedTestQuery(
  name: string,
  query: CapturedTestQuery,
  planCacheMode: ExplainPlanCacheMode,
  analyzeTables: PlanStatisticsRefresh,
  localSettings?: Readonly<Record<string, string>>,
): Promise<unknown> {
  await analyzeTables()
  return (await explainAnalyze(name, query.text, query.values, { planCacheMode, localSettings }))
    .plan
}

export function planIndexNames(plan: unknown): string[] {
  return collectPlanNodes(plan)
    .map(node => node['Index Name'])
    .filter((name): name is string => typeof name === 'string')
}

export function collectPlanNodes(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value.flatMap(collectPlanNodes)
  if (typeof value !== 'object' || value === null) return []
  const record = value as Record<string, unknown>
  return [record, ...Object.values(record).flatMap(collectPlanNodes)]
}

// The expression has no supporting index. Reading markdown also rules out an index-only scan.
export const userScanProbe = {
  unindexed:
    '/* scanProbeUsers */ SELECT markdown FROM users WHERE reverse(id::text) = reverse($1::uuid::text)',
  indexed: '/* lookupProbeUser */ SELECT markdown FROM users WHERE id = $1::uuid',
} as const

export async function withScanProbeUsers<T>(
  source: URL,
  capture: (transaction: TransactionQuery, id: string) => Promise<T>,
): Promise<T> {
  const url = new URL(source)
  const database = `voucha_tmp_scan_${randomUUID().replaceAll('-', '')}`
  url.pathname = `/${database}`
  await using cleanup = new AsyncDisposableStack()
  // no-mistakes-disable-next-line postgres-no-test-state-mutation -- Planner statistics require a unique, empty database with no concurrent writers.
  await write(`/* createScanProbeDatabase */ CREATE DATABASE "${database}" TEMPLATE template0`)
  cleanup.defer(async () => {
    // no-mistakes-disable-next-line postgres-no-test-state-mutation -- Registered only after creating this UUID-named database and run after its pool closes.
    await write(`/* dropScanProbeDatabase */ DROP DATABASE "${database}"`)
  })
  const pool = new Pool({ connectionString: url.href, max: 1 })
  pool.on('error', error => console.error('Scan probe pool error', error))
  cleanup.defer(() => pool.end())
  await using transaction = await beginTransaction({ client: pool })
  // no-mistakes-disable-next-line postgres-no-test-state-mutation -- This table belongs to the private database and rolls back with the fixture transaction.
  await transaction(`/* createScanProbeUsers */ CREATE TABLE users (
    id uuid PRIMARY KEY, markdown text NOT NULL
  )`)
  // Spread a full ANALYZE sample over enough heap pages to favor a single primary-key lookup.
  const { rows } = await transaction<{ id: string }>(`/* seedScanProbeUsers */
    INSERT INTO users (id, markdown)
    SELECT uuidv7(), repeat('x', 1500) FROM generate_series(1, 100)
    RETURNING id`)
  await transaction('/* analyzeScanProbeUsers */ ANALYZE users')
  return await capture(transaction, rows[0]!.id)
}
