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
