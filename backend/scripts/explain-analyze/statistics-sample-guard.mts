import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'
import { write, type TransactionQuery } from '@data-stores/psql'
import { getScenarioContract, type ScenarioPlanContract } from './plan-expectations.mts'
import { assertBoundedIndexRead } from './plan-max-processed-rows.mts'
import { summarizePlan } from './plan-summary.mts'
import { baseRelationName } from './plan-nodes.mts'
import { OVERSIZED_GATED_TABLES } from './statistics-sample-guard-data.mts'
import {
  ANALYZE_ROWS_PER_STATISTICS_TARGET,
  describeSampleOverflow,
  findUncoveredOverflows,
  type ResultWithOverflows,
  type SampleOverflow,
} from './statistics-sample-baseline.mts'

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

/** A gated plan scanned a relation that `pg_class` returned no statistics for. */
export class MissingStatisticsError extends Error {}

export interface RelationRead {
  /** The relation the plan scanned: a partition leaf, whose statistics the planner used. */
  relation: string
  /** The partitioned parent, or the relation itself; the key a baseline entry uses. */
  table: string
  /** The condition text of every node that read the relation, which names the gated columns. */
  conditions: string
}

export interface RelationStatistics {
  relation: string
  reltuples: number
  /** Column name to attstattarget; -1 is the server default. */
  columnTargets: Readonly<Record<string, number>>
}

/**
 * The relations a scenario's own row gates name (`maxProcessedRows` and `noSeqScan`), read from the
 * contract, then matched to the plan nodes that scanned them, so there is no hand-kept list. A
 * partitioned parent resolves to the leaves the plan scanned, whose statistics the planner used.
 * A relation leaves the sample check only after its additional index check passes.
 */
export function gatedRelationReads(
  result: ExplainResult,
  { expectations } = getScenarioContract(result.scenario_id ?? ''),
): RelationRead[] {
  const gated = new Set(
    expectations.flatMap(expectation =>
      expectation.kind === 'maxProcessedRows' || expectation.kind === 'noSeqScan'
        ? [expectation.relation]
        : [],
    ),
  )
  if (gated.size === 0) return []
  const nodes = collectPlanNodes(result.plan)
  for (const expectation of expectations) {
    if (expectation.kind !== 'boundedIndexRead') continue
    try {
      assertBoundedIndexRead(result, nodes, expectation)
    } catch (err) {
      if (err instanceof Error) err.message += `\nPlan it got:\n${summarizePlan(result.plan)}`
      throw err
    }
    gated.delete(expectation.relation)
  }
  const reads = new Map<string, { table: string; conditions: string[] }>()
  for (const node of nodes) {
    const relation = node['Relation Name']
    const table = baseRelationName(node)
    if (typeof relation !== 'string' || !gated.has(table)) continue
    const read = reads.get(relation) ?? { table, conditions: [] }
    for (const key of CONDITION_KEYS) read.conditions.push(stringFromUnknown(node[key] ?? ''))
    reads.set(relation, read)
  }
  return [...reads].map(([relation, read]) => ({
    relation,
    table: read.table,
    conditions: read.conditions.join(' '),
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
    if (!entry)
      throw new MissingStatisticsError(
        `EXPLAIN gate reads ${read.relation}, which has no pg_class statistics row`,
      )
    // A reltuples of -1 means the table was never analyzed, so no sample was taken.
    if (entry.reltuples <= sampleLimit) continue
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
        table: read.table,
        reltuples: entry.reltuples,
        sampleLimit,
        uncoveredColumns,
      })
  }
  return overflows
}

interface StatisticsRow {
  relation: string
  reltuples: number
  column_name: string
  attstattarget: number
  default_statistics_target: number
}

/** Preserve sample warnings as context for plan variation between runs. */
export async function reportGatedTableSample(
  result: ExplainResult,
  contract: ScenarioPlanContract,
  transaction?: TransactionQuery,
): Promise<void> {
  const reads = gatedRelationReads(result, contract)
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
  if (defaultStatisticsTarget === undefined)
    throw new MissingStatisticsError(
      `EXPLAIN scenario ${result.scenario_id ?? 'unknown'} gates ${reads.map(read => read.relation).join(', ')}, which have no pg_class statistics rows`,
    )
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
  const overflows = findSampleOverflows(reads, [...statistics.values()], defaultStatisticsTarget)
  const uncovered = findUncoveredOverflows(overflows, OVERSIZED_GATED_TABLES)
  if (uncovered.length > 0)
    for (const { overflow, recorded } of uncovered)
      console.error(
        `EXPLAIN advisory: ${describeSampleOverflow(result.scenario_id ?? 'unknown', overflow, recorded)}`,
      )
  if (overflows.length > 0) {
    const overflowRows: Record<string, number> = {}
    for (const overflow of overflows)
      overflowRows[overflow.table] = Math.max(overflowRows[overflow.table] ?? 0, overflow.reltuples)
    ;(result as ResultWithOverflows).sample_overflow_rows = overflowRows
  }
}
