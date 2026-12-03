import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'
import { write, type TransactionQuery } from '@data-stores/psql'
import { getScenarioContract } from './plan-expectations.mts'
import { baseRelationName } from './plan-nodes.mts'

/**
 * ANALYZE samples 300 * statistics target rows per table. Past that the statistics are a random
 * sample, so a gate that bounds the rows a plan processed can flip between runs (#7302, #7168).
 */
export const ANALYZE_ROWS_PER_STATISTICS_TARGET = 300

const CONDITION_KEYS = [
  'Index Cond',
  'Recheck Cond',
  'Filter',
  'Join Filter',
  'Hash Cond',
  'Merge Cond',
  'Order By',
  'TID Cond',
] as const

export interface RelationRead {
  relation: string
  /** The condition text of every node that read the relation, which names the gated columns. */
  conditions: string
}

export interface RelationStatistics {
  relation: string
  reltuples: number
  /** Column name to attstattarget; -1 is the server default. */
  columnTargets: Readonly<Record<string, number>>
}

export interface SampleOverflow {
  relation: string
  reltuples: number
  sampleLimit: number
  /** Gated columns whose target is too low to cover the table; empty when no column is gated. */
  uncoveredColumns: readonly string[]
}

/**
 * The relations a scenario's own row gates name (`maxProcessedRows` and `noSeqScan`), read from the
 * contract, then matched to the plan nodes that scanned them, so there is no hand-kept list. A
 * partitioned parent resolves to the leaves the plan scanned, whose statistics the planner used.
 */
export function gatedRelationReads(result: ExplainResult): RelationRead[] {
  const gated = new Set(
    getScenarioContract(result.scenario_id ?? '').expectations.flatMap(expectation =>
      expectation.kind === 'maxProcessedRows' || expectation.kind === 'noSeqScan'
        ? [expectation.relation]
        : [],
    ),
  )
  if (gated.size === 0) return []
  const conditionsByRelation = new Map<string, string[]>()
  for (const node of collectPlanNodes(result.plan)) {
    const relation = node['Relation Name']
    if (typeof relation !== 'string' || !gated.has(baseRelationName(node))) continue
    const conditions = conditionsByRelation.get(relation) ?? []
    for (const key of CONDITION_KEYS) conditions.push(stringFromUnknown(node[key] ?? ''))
    conditionsByRelation.set(relation, conditions)
  }
  return [...conditionsByRelation].map(([relation, conditions]) => ({
    relation,
    conditions: conditions.join(' '),
  }))
}

/** A table whose gated columns all carry a target big enough to sample every row is stable too. */
export function findSampleOverflows(
  reads: readonly RelationRead[],
  statistics: readonly RelationStatistics[],
  defaultStatisticsTarget: number,
): SampleOverflow[] {
  const sampleLimit = ANALYZE_ROWS_PER_STATISTICS_TARGET * defaultStatisticsTarget
  const byRelation = new Map(statistics.map(entry => [entry.relation, entry]))
  const overflows: SampleOverflow[] = []
  for (const read of reads) {
    const entry = byRelation.get(read.relation)
    // A reltuples of -1 means the table was never analyzed, so no sample was taken.
    if (!entry || entry.reltuples <= sampleLimit) continue
    const gatedColumns = Object.keys(entry.columnTargets).filter(column =>
      new RegExp(String.raw`\b${column}\b`).test(read.conditions),
    )
    const uncoveredColumns = gatedColumns.filter(column => {
      const target = entry.columnTargets[column] ?? -1
      const effective = target < 0 ? defaultStatisticsTarget : target
      return ANALYZE_ROWS_PER_STATISTICS_TARGET * effective < entry.reltuples
    })
    if (gatedColumns.length === 0 || uncoveredColumns.length > 0)
      overflows.push({
        relation: read.relation,
        reltuples: entry.reltuples,
        sampleLimit,
        uncoveredColumns,
      })
  }
  return overflows
}

export function describeSampleOverflow(scenarioId: string, overflow: SampleOverflow): string {
  const { relation, reltuples, sampleLimit, uncoveredColumns } = overflow
  const why =
    uncoveredColumns.length > 0
      ? `columns ${uncoveredColumns.join(', ')} have a statistics target too low for ${reltuples} rows`
      : 'no gated column has a raised statistics target'
  return (
    `EXPLAIN scenario ${scenarioId} reads ${relation} with ${reltuples} rows, over the ` +
    `${sampleLimit} rows ANALYZE samples (${ANALYZE_ROWS_PER_STATISTICS_TARGET} x ` +
    `default_statistics_target); ${why}, so its plan can flip between runs. Shrink the ` +
    `${relation} seed, or raise the statistics target on the gated columns in the seed setup ` +
    `(ALTER TABLE ${relation} ALTER COLUMN <column> SET STATISTICS <n>, then ANALYZE ${relation}).`
  )
}

interface StatisticsRow {
  relation: string
  reltuples: number
  column_name: string
  attstattarget: number
  default_statistics_target: number
}

/** Fail before a gate judges a plan whose statistics came from a random sample. */
export async function assertGatedTablesFitAnalyzeSample(
  result: ExplainResult,
  transaction?: TransactionQuery,
): Promise<void> {
  const reads = gatedRelationReads(result)
  if (reads.length === 0) return
  const query = transaction ?? write
  const { rows } = await query<StatisticsRow>(
    `/* explainAssertAnalyzeSample */
    SELECT c.relname AS relation, c.reltuples::float8 AS reltuples, a.attname AS column_name,
      COALESCE(a.attstattarget, -1)::int AS attstattarget,
      current_setting('default_statistics_target')::int AS default_statistics_target
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.oid = ANY (SELECT to_regclass(quote_ident(name))::oid FROM unnest($1::text[]) AS name)`,
    [reads.map(read => read.relation)],
  )
  const defaultStatisticsTarget = rows[0]?.default_statistics_target
  if (defaultStatisticsTarget === undefined) return
  const statistics = new Map<
    string,
    RelationStatistics & { columnTargets: Record<string, number> }
  >()
  for (const row of rows) {
    const entry = statistics.get(row.relation) ?? {
      relation: row.relation,
      reltuples: row.reltuples,
      columnTargets: {},
    }
    entry.columnTargets[row.column_name] = row.attstattarget
    statistics.set(row.relation, entry)
  }
  const [overflow] = findSampleOverflows(reads, [...statistics.values()], defaultStatisticsTarget)
  if (overflow) throw new Error(describeSampleOverflow(result.scenario_id ?? 'unknown', overflow))
}
