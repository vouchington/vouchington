import {
  CLASSIFIER_RESULT_PARTITION_TABLES,
  USER_DATA_REQUEST_PARTITION_TABLES,
} from './config-driven/utils/partition-config.mts'
import { PARTITION_POLICIES } from './schema-growth-registry.mts'
import type { QueryExecutor } from './types.mts'

const families = {
  classifier: CLASSIFIER_RESULT_PARTITION_TABLES,
  'user-data-request': USER_DATA_REQUEST_PARTITION_TABLES,
}
type Operator = keyof typeof families

export class PartitionBelowMinimumError extends Error {}

type CatalogRow = {
  splitting: boolean
  validate_timeout: boolean
  name: string
  estimated_rows: number
  children: { name: string; bound: string; size_bytes: number }[]
}

export async function readPartitionSizes(query: QueryExecutor, operator?: Operator) {
  const names = operator ? families[operator] : [...PARTITION_POLICIES.keys()]
  const { rows } = await query<CatalogRow>(
    `/* listPartitionStatusRows */
    SELECT parent.relname AS name,
      bool_or(EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=child.oid AND c.conname ~ '^fs_(scan|validate_timeout)_')) AS splitting,
      bool_or(EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=child.oid AND c.conname ~ '^fs_validate_timeout_')) AS validate_timeout,
      sum(greatest(child.reltuples, 0)::double precision) AS estimated_rows,
      coalesce(json_agg(json_build_object(
        'name', child.relname,
        'bound', pg_get_expr(child.relpartbound, child.oid),
        'size_bytes', pg_total_relation_size(child.oid)
      ) ORDER BY child.relname) FILTER (WHERE $2 AND child.oid IS NOT NULL), '[]') AS children
    FROM pg_class parent
    LEFT JOIN pg_inherits link ON link.inhparent = parent.oid
    LEFT JOIN pg_class child ON child.oid = link.inhrelid
    WHERE parent.relnamespace = current_schema()::regnamespace
      AND parent.relkind = 'p' AND parent.relname = ANY($1::name[])
    GROUP BY parent.oid ORDER BY parent.relname`,
    [names, !operator],
  )
  const byName = new Map(rows.map(row => [row.name, row]))
  return names.map(name => {
    const thresholds = PARTITION_POLICIES.splitThresholds.get(name)
    if (!thresholds) throw new Error(`Missing partition thresholds for ${name}`)
    const row = byName.get(name)
    const splitOperator: Operator | null = families.classifier.some(table => table === name)
      ? 'classifier'
      : families['user-data-request'].some(table => table === name)
        ? 'user-data-request'
        : null
    return {
      name,
      estimated_rows: row?.estimated_rows ?? 0,
      children: row?.children ?? [],
      minimum_split_rows: thresholds.minimumSplitRows,
      high_water_rows: thresholds.highWaterRows,
      split_operator: splitOperator,
      ...(row?.splitting ? { first_split_pending: true as const } : {}),
      ...(row?.validate_timeout ? { split_refusal: 'validate_timeout' as const } : {}),
    }
  })
}

export async function assertPartitionMinimum(
  query: QueryExecutor,
  operator: Operator,
  allowPending = false,
) {
  const tables = await readPartitionSizes(query, operator)
  for (const table of tables) {
    if (!allowPending && table.first_split_pending)
      throw new PartitionBelowMinimumError(`A forward split is in progress for ${table.name}`)
    if (table.estimated_rows < table.minimum_split_rows) {
      throw new PartitionBelowMinimumError(
        `${table.name} has an estimated ${table.estimated_rows} rows. Splitting requires at least ${table.minimum_split_rows} rows.`,
      )
    }
  }
}
