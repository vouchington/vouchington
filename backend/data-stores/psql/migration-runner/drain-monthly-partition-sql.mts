import { assertSafeSqlIdentifier } from '@vouchington/postgres/partitions'
import { PARTITION_DROP_POLICIES } from '../config-driven/utils/partition-drop-policies.mts'
import type { PreDetachReferenceCleanup } from '../config-driven/utils/partition-pre-detach-cleanups.mts'

type ColumnPair = readonly [column: string, parentColumn: string]

function uniqueIdentifiers(identifiers: readonly string[]): string[] {
  return [...new Set(identifiers)]
}

function assertSafeAnnotation(annotation: string): string {
  if (!annotation || annotation.includes('*/')) {
    throw new Error(`Invalid SQL annotation: ${annotation}`)
  }
  return annotation
}

function readyFilterClauses(predicates: readonly string[]): string[] {
  return predicates.map(predicate => `(${predicate}) IS NOT TRUE`)
}

function resolveCleanupColumns(
  cleanup: PreDetachReferenceCleanup,
  parentKeyColumn: string,
): {
  refTable: string
  fkPairs: readonly ColumnPair[]
  rangeColumn: string
  keyColumns: readonly string[] | undefined
} {
  const refTable = assertSafeSqlIdentifier(cleanup.table)
  const fkPairs: readonly ColumnPair[] =
    cleanup.action === 'set-null'
      ? [[assertSafeSqlIdentifier(cleanup.column), parentKeyColumn]]
      : cleanup.columns.map(([column, parentColumn]) => [
          assertSafeSqlIdentifier(column),
          assertSafeSqlIdentifier(parentColumn),
        ])
  const rangePair = fkPairs.find(([, parentColumn]) => parentColumn === parentKeyColumn)
  if (!rangePair) {
    throw new Error(
      `Cleanup on ${refTable} does not reference parent partition key ${parentKeyColumn}`,
    )
  }
  const keyColumns = cleanup.keyColumns?.map(column => assertSafeSqlIdentifier(column))
  return { refTable, fkPairs, rangeColumn: rangePair[0], keyColumns }
}

function buildDrainStatement(
  cleanup: PreDetachReferenceCleanup,
  partition: string,
  parentKeyColumn: string,
  parentInFlightPredicates: readonly string[],
): string {
  const annotation = assertSafeAnnotation(cleanup.drainAnnotation)
  const { refTable, fkPairs, rangeColumn, keyColumns } = resolveCleanupColumns(
    cleanup,
    parentKeyColumn,
  )
  const parentReadyClauses = readyFilterClauses(parentInFlightPredicates)
  const refReadyClauses = readyFilterClauses(
    PARTITION_DROP_POLICIES[refTable]?.inFlightPredicates ?? [],
  )

  const parentSelectCols = uniqueIdentifiers(fkPairs.map(([, parentCol]) => parentCol)).join(', ')
  const parentJoinConditions = fkPairs
    .map(([col, parentCol]) => `parent.${parentCol} = ref.${col}`)
    .join(' AND ')
  const parentSubquery = `JOIN (
      SELECT ${parentSelectCols}
      FROM ${partition}${
        parentReadyClauses.length > 0
          ? `\n      WHERE ${parentReadyClauses.join('\n        AND ')}`
          : ''
      }
    ) AS parent ON ${parentJoinConditions}`

  const fkCols = fkPairs.map(([col]) => col)
  const nonNullClauses = fkCols.map(col => `${col} IS NOT NULL`)

  const scannedSelect = keyColumns
    ? keyColumns.map((col, index) => `ref.${col} AS _k${index}`).join(', ')
    : 'ref.ctid AS _ctid'
  const batchSelect = keyColumns ? keyColumns.map((_, index) => `_k${index}`).join(', ') : '_ctid'
  const orderByCols = uniqueIdentifiers([...fkCols, ...(keyColumns ?? [])])
    .map(col => `ref.${col}`)
    .join(', ')

  const refSubquerySelectCols = uniqueIdentifiers([...fkCols, ...(keyColumns ?? ['ctid'])]).join(
    ', ',
  )
  const refSourceAndWhere =
    refReadyClauses.length > 0
      ? `FROM (
      SELECT ${refSubquerySelectCols}
      FROM ${refTable}
      WHERE ${rangeColumn} >= $1::uuid
        AND ${rangeColumn} < $2::uuid
        AND ${nonNullClauses.join('\n        AND ')}
        AND ${refReadyClauses.join('\n        AND ')}
    ) AS ref
    ${parentSubquery}`
      : `FROM ${refTable} AS ref
    ${parentSubquery}
    WHERE ref.${rangeColumn} >= $1::uuid
      AND ref.${rangeColumn} < $2::uuid
      AND ${nonNullClauses.map(clause => `ref.${clause}`).join('\n      AND ')}`

  const mutatedJoin = keyColumns
    ? keyColumns.map((col, index) => `ref.${col} = batch._k${index}`).join(' AND ')
    : 'ref.ctid = batch._ctid'
  const mutatedExtraPredicates = [
    ...(keyColumns ? [`ref.${rangeColumn} >= $1::uuid`, `ref.${rangeColumn} < $2::uuid`] : []),
    ...refReadyClauses,
  ]
  const mutatedWhere = [mutatedJoin, ...mutatedExtraPredicates].join('\n      AND ')
  const mutatedBody =
    cleanup.action === 'set-null'
      ? `UPDATE ${refTable} AS ref
    SET ${assertSafeSqlIdentifier(cleanup.column)} = NULL
    FROM batch
    WHERE ${mutatedWhere}
    RETURNING 1`
      : `DELETE FROM ${refTable} AS ref
    USING batch
    WHERE ${mutatedWhere}
    RETURNING 1`

  return `/* ${annotation} */
  WITH scanned AS (
    SELECT ${scannedSelect}
    ${refSourceAndWhere}
    ORDER BY ${orderByCols}
    LIMIT ($3::int + 1)
  ),
  batch AS (SELECT ${batchSelect} FROM scanned LIMIT $3::int),
  mutated AS (
    ${mutatedBody}
  )
  SELECT (SELECT count(*) > $3::int FROM scanned) AS has_more,
         (SELECT count(*)::int FROM mutated) AS affected`
}

/** Generates bounded, unlocked reference-drain SQL from the retirement cleanup policy. */
export function buildDrainStatements(table: string, partition: string): string[] {
  const safeTable = assertSafeSqlIdentifier(table)
  const safePartition = assertSafeSqlIdentifier(partition)
  const policy = PARTITION_DROP_POLICIES[safeTable]
  const cleanups = policy?.preDetachReferenceCleanups ?? []
  if (cleanups.length === 0) return []
  if (!policy?.partitionKeyColumn) {
    throw new Error(`Missing partitionKeyColumn in policy for ${safeTable}`)
  }
  const parentKeyColumn = assertSafeSqlIdentifier(policy.partitionKeyColumn)
  const parentInFlightPredicates = policy.inFlightPredicates ?? []
  return cleanups.map(cleanup =>
    buildDrainStatement(cleanup, safePartition, parentKeyColumn, parentInFlightPredicates),
  )
}
