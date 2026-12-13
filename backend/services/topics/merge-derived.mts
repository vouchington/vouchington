import { assertWhitelistedSqlIdentifier, type TransactionQuery } from '@data-stores/psql'

import { derivedReferences } from './merge-derived-references.mts'

export { derivedReferences }

const derivedTableNames = derivedReferences.map(([table]) => table)
const derivedColumnNames = derivedReferences.map(([, column]) => column)

/** Removes one bounded page of obsolete rows from one derived table. */
export async function deleteMergedTopicDerivedPage(
  query: TransactionQuery,
  tablePosition: number,
  sourceId: string,
  limit: number,
): Promise<boolean> {
  const reference = derivedReferences[tablePosition]
  if (!reference) return false
  // Keep the phase inventory and tuple-based page together. The bounded DELETE rule
  // cannot prove the (tableoid, ctid) join on literal branches.
  const [tableName, columnName] = reference
  const table = assertWhitelistedSqlIdentifier(
    tableName,
    derivedTableNames,
    'topicMergeDerivedTable',
  )
  const column = assertWhitelistedSqlIdentifier(
    columnName,
    derivedColumnNames,
    'topicMergeDerivedColumn',
  )
  // Revisit the table even if concurrent updates replaced all selected tuples before deletion.
  const {
    rows: [page],
  } = await query<{ selected: boolean }>(
    `/* deleteMergedTopicDerivedPage */
      WITH page AS MATERIALIZED (
        SELECT source.tableoid, source.ctid FROM ${table} source
        WHERE source.${column} = $1::uuid LIMIT $2
      ), removed AS (
        DELETE FROM ${table} target USING page
        WHERE target.tableoid = page.tableoid AND target.ctid = page.ctid
          AND target.${column} = $1::uuid
      )
      SELECT EXISTS (SELECT 1 FROM page) AS selected`,
    [sourceId, limit],
  )
  return page!.selected
}
