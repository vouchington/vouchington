import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function readTestDecisionHistoryPartitions(tables: readonly string[]) {
  const { rows } = await read<{ name: string; bounds: string }>(sql`
    /* readTestDecisionHistoryPartitions */
    SELECT parent.relname AS name, pg_get_expr(child.relpartbound, child.oid) AS bounds
    FROM pg_inherits inheritance
    JOIN pg_class parent ON parent.oid = inheritance.inhparent
    JOIN pg_class child ON child.oid = inheritance.inhrelid
    WHERE parent.relname = ANY(${tables}::text[])
    ORDER BY parent.relname, child.relname`)
  return rows
}
