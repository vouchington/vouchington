import type { ExplainResult } from '@vouchington/explain-plan'
import { OVERSIZED_GATED_TABLES } from './statistics-sample-guard-data.mts'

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

/**
 * Baseline tables no capture read over the limit, so each is out of every gate or back under the
 * limit. Runs over the merged results of every shard, like the sequential scan baseline.
 */
export function findStaleSampleBaseline(
  results: readonly ExplainResult[],
  baseline: SampleBaseline = OVERSIZED_GATED_TABLES,
): string[] {
  const observed = new Set(
    results.flatMap(result =>
      Object.keys((result as ResultWithOverflows).sample_overflow_rows ?? {}),
    ),
  )
  return Object.keys(baseline)
    .filter(relation => !observed.has(relation))
    .toSorted()
}

export function assertNoStaleSampleBaseline(
  results: readonly ExplainResult[],
  baseline: SampleBaseline = OVERSIZED_GATED_TABLES,
): void {
  const stale = findStaleSampleBaseline(results, baseline)
  if (stale.length > 0)
    throw new Error(
      `OVERSIZED_GATED_TABLES lists tables no gated read exceeds the ANALYZE sample with: ` +
        `${stale.join(', ')}. Remove them from statistics-sample-guard-data.mts.`,
    )
}
