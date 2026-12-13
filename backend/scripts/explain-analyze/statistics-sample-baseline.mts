import type { ExplainResult } from '@vouchington/explain-plan'
import { EXPLAIN_SHARDS, SHARD_SCENARIO_IDS, type ExplainShard } from './explain-shards.mts'
import { OVERSIZED_GATED_TABLES, SAMPLE_CONTRIBUTORS } from './statistics-sample-guard-data.mts'

/**
 * ANALYZE samples 300 * statistics target rows per table. Past that the statistics are a random
 * sample, so a gate that bounds the rows a plan processed can flip between runs (#7302, #7168).
 */
export const ANALYZE_ROWS_PER_STATISTICS_TARGET = 300

export interface SampleOverflow {
  /** The relation the plan scanned, which may be a partition leaf. */
  relation: string
  /** The partitioned parent, or the relation itself: the key a baseline entry uses. */
  table: string
  reltuples: number
  sampleLimit: number
  /** Gated columns whose target is too low to cover the table; empty when no column is gated. */
  uncoveredColumns: readonly string[]
}

/** A recorded table may read this far past its recorded count before the guard fails. */
export const BASELINE_GROWTH_TOLERANCE = 1.1

export type SampleBaseline = Readonly<Record<string, number>>

export function describeSampleOverflow(
  scenarioId: string,
  overflow: SampleOverflow,
  recorded?: number,
): string {
  const { relation, table, reltuples, sampleLimit } = overflow
  const state =
    recorded === undefined
      ? `${table} is not in OVERSIZED_GATED_TABLES`
      : `${table} grew more than ${Math.round((BASELINE_GROWTH_TOLERANCE - 1) * 100)}% past its recorded ${recorded} rows`
  return (
    `EXPLAIN scenario ${scenarioId} gates a read of ${relation === table ? table : `${table} (${relation})`} with ${reltuples} rows, over the ` +
    `${sampleLimit} rows ANALYZE samples (${ANALYZE_ROWS_PER_STATISTICS_TARGET} x ` +
    `default_statistics_target), so its plan can flip between runs; ${state}. Make the query ` +
    `bounded so it reads a bounded slice of ${table} rather than adding ${table} to or ` +
    `growing its entry in the baseline (statistics-sample-guard-data.mts). A raised statistics ` +
    `target on the gated columns also passes (ALTER TABLE ${relation} ALTER COLUMN <column> ` +
    `SET STATISTICS <n>, then ANALYZE ${relation}).`
  )
}

/** The overflows the baseline does not cover: a table missing from it, or grown past tolerance. */
export function findUncoveredOverflows(
  overflows: readonly SampleOverflow[],
  baseline: SampleBaseline,
): { overflow: SampleOverflow; recorded?: number }[] {
  return overflows.flatMap(overflow => {
    const recorded = baseline[overflow.table]
    return recorded === undefined || overflow.reltuples > recorded * BASELINE_GROWTH_TOLERANCE
      ? [{ overflow, recorded }]
      : []
  })
}

export type ResultWithOverflows = ExplainResult & { sample_overflow_rows?: Record<string, number> }

// mergeShardCaptures validates every selected shard's manifest before analysis.
// Full runs check the entire baseline independently of the contributor lists.
export function findStaleSampleBaseline(
  results: readonly ResultWithOverflows[],
  repeatedResults: readonly ResultWithOverflows[],
  partialShards?: readonly ExplainShard[],
): string[] {
  const candidates =
    partialShards === undefined
      ? Object.keys(OVERSIZED_GATED_TABLES)
      : Object.entries(SAMPLE_CONTRIBUTORS)
          .filter(([, shards]) => shards.every(shard => partialShards.includes(shard)))
          .map(([table]) => table)
  if (candidates.length === 0) return []

  const stale = new Set(candidates)
  for (const capture of [results, repeatedResults]) {
    for (const result of capture) {
      for (const table of Object.keys(result.sample_overflow_rows ?? {})) stale.delete(table)
      if (stale.size === 0) return []
    }
  }
  return [...stale].toSorted()
}

export function assertNoStaleSampleBaseline(
  results: readonly ExplainResult[],
  repeatedResults: readonly ExplainResult[],
  partialShards?: readonly ExplainShard[],
): void {
  const stale = findStaleSampleBaseline(results, repeatedResults, partialShards)
  if (stale.length > 0)
    throw new Error(
      `OVERSIZED_GATED_TABLES lists tables no gated read exceeds the ANALYZE sample with: ` +
        `${stale.join(', ')}. Remove them from statistics-sample-guard-data.mts.`,
    )
}

// Partial runs rely on these lists to decide when a table is safe to call stale.
export function assertSampleContributors(
  results: readonly ResultWithOverflows[],
  repeatedResults: readonly ResultWithOverflows[],
): void {
  const shardByScenario = new Map<string, ExplainShard>()
  for (const shard of EXPLAIN_SHARDS) {
    for (const id of SHARD_SCENARIO_IDS[shard]) shardByScenario.set(id, shard)
  }

  const contributors: Readonly<Record<string, readonly ExplainShard[]>> = SAMPLE_CONTRIBUTORS
  const missing = new Set<string>()
  for (const capture of [results, repeatedResults]) {
    for (const result of capture) {
      if (!result.scenario_id) continue
      const shard = shardByScenario.get(result.scenario_id)
      if (!shard) continue
      for (const table of Object.keys(result.sample_overflow_rows ?? {})) {
        if (!Object.hasOwn(contributors, table)) continue
        if (!contributors[table]?.includes(shard)) missing.add(`${table}: ${shard}`)
      }
    }
  }
  if (missing.size > 0)
    throw new Error(
      `SAMPLE_CONTRIBUTORS is missing overflow shards for ${[...missing].toSorted().join(', ')}. Update statistics-sample-guard-data.mts.`,
    )
}
