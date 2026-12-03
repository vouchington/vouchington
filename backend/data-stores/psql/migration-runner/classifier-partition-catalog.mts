import { assertSafeSqlIdentifier } from '@vouchington/postgres/partitions'
import { CLASSIFIER_RESULT_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import type { QueryExecutor } from '../types.mts'
import {
  CLASSIFIER_PARTITION_MAX_TOTAL_ROWS,
  matchesClassifierPartitionBound,
} from './classifier-partition-range.mts'

export type ClassifierResultTable =
  | 'topic_classifier_results'
  | 'story_classifier_results'
  | 'community_prompt_classifier_results'
  | 'classifier_decision_batch_candidates'

export const CLASSIFIER_RESULT_TABLES: readonly ClassifierResultTable[] =
  CLASSIFIER_RESULT_PARTITION_TABLES.map(
    table => assertSafeSqlIdentifier(table) as ClassifierResultTable,
  )

export type ClassifierChild = {
  parent_table: string | null
  partition_name: string
  partition_bound: string | null
}

export async function readClassifierChildren(
  query: QueryExecutor,
  nameSuffix: string,
): Promise<ClassifierChild[]> {
  const names = CLASSIFIER_RESULT_TABLES.flatMap(table => [
    `${table}__default`,
    `${table}__${nameSuffix}`,
  ])
  const { rows } = await query<ClassifierChild>(
    `/* readClassifierChildren */
    SELECT parent.relname AS parent_table, child.relname AS partition_name,
      pg_get_expr(child.relpartbound, child.oid) AS partition_bound
    FROM pg_class AS child
    JOIN pg_namespace AS child_ns ON child_ns.oid = child.relnamespace
    LEFT JOIN pg_inherits AS inheritance ON inheritance.inhrelid = child.oid
    LEFT JOIN pg_class AS parent ON parent.oid = inheritance.inhparent
    WHERE child_ns.nspname = current_schema()
      AND child.relname = ANY($1::text[])`,
    [names],
  )
  return rows
}

export function allRangesAttached(
  children: readonly ClassifierChild[],
  nameSuffix: string,
  fromId: string,
  toId: string,
): boolean {
  const matches = children.filter(child => child.partition_name.endsWith(`__${nameSuffix}`))
  if (matches.length === 0) return false
  if (matches.length !== CLASSIFIER_RESULT_TABLES.length) {
    throw new Error('Classifier partition range is incomplete')
  }
  const byParent = new Map(matches.map(child => [child.parent_table, child]))
  for (const table of CLASSIFIER_RESULT_TABLES) {
    const child = byParent.get(table)
    if (
      child?.partition_name !== `${table}__${nameSuffix}` ||
      !child.partition_bound ||
      !matchesClassifierPartitionBound(child.partition_bound, fromId, toId)
    ) {
      throw new Error('Classifier partition range has unexpected bounds')
    }
  }
  return true
}

export function assertAllRangesAttached(
  children: readonly ClassifierChild[],
  nameSuffix: string,
  fromId: string,
  toId: string,
): void {
  if (!allRangesAttached(children, nameSuffix, fromId, toId)) {
    throw new Error('Classifier partition range is incomplete')
  }
}

export function assertEveryDefaultAttached(children: readonly ClassifierChild[]): void {
  for (const table of CLASSIFIER_RESULT_TABLES) {
    if (
      !children.some(
        child => child.parent_table === table && child.partition_name === `${table}__default`,
      )
    ) {
      throw new Error(`Classifier result DEFAULT is missing for ${table}`)
    }
  }
}

type DefaultSample = { parent_table: string; row_count: number; outside_range: boolean }

export async function assertDefaultsFitRange(
  query: QueryExecutor,
  fromId: string,
  toId: string,
  maxDefaultRows: number,
): Promise<void> {
  const { rows } = await query<DefaultSample>(
    `/* assertDefaultsFitRange */
    WITH samples AS (
      SELECT 'topic_classifier_results'::text AS parent_table, batch_id
      FROM (SELECT batch_id FROM ONLY topic_classifier_results__default ORDER BY batch_id LIMIT $1) AS sample
      UNION ALL
      SELECT 'story_classifier_results'::text, batch_id
      FROM (SELECT batch_id FROM ONLY story_classifier_results__default ORDER BY batch_id LIMIT $1) AS sample
      UNION ALL
      SELECT 'community_prompt_classifier_results'::text, batch_id
      FROM (SELECT batch_id FROM ONLY community_prompt_classifier_results__default ORDER BY batch_id LIMIT $1) AS sample
      UNION ALL
      SELECT 'classifier_decision_batch_candidates'::text, batch_id
      FROM (SELECT batch_id FROM ONLY classifier_decision_batch_candidates__default ORDER BY batch_id LIMIT $1) AS sample
    )
    SELECT parent_table, count(*)::int AS row_count,
      bool_or(batch_id < $2::uuid OR batch_id >= $3::uuid) AS outside_range
    FROM samples GROUP BY parent_table`,
    [maxDefaultRows + 1, fromId, toId],
  )
  const totalRows = rows.reduce((total, { row_count }) => total + row_count, 0)
  if (totalRows > CLASSIFIER_PARTITION_MAX_TOTAL_ROWS) {
    throw new Error('Classifier result DEFAULT total row cap exceeded')
  }
  if (rows.length === 0) {
    throw new Error('Classifier result DEFAULT has no rows to split into a range')
  }
  const samplesByTable = new Map(rows.map(row => [row.parent_table, row]))
  for (const table of CLASSIFIER_RESULT_TABLES) {
    const sample = samplesByTable.get(table)
    if (!sample) continue
    if (sample.row_count > maxDefaultRows) {
      throw new Error(`Classifier result DEFAULT row cap exceeded for ${table}`)
    }
    if (sample.outside_range) {
      throw new Error(`Classifier result DEFAULT extends outside the requested range for ${table}`)
    }
  }
}
