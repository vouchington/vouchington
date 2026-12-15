import { read } from '../../../data-stores/psql/index.mts'

export type DirectPartitionChildForeignKeyRow = {
  owner_table_name: string
  constraint_name: string
  target_child_table_name: string
  target_parent_table_name: string
}

export async function getDirectPartitionChildForeignKeyRows(): Promise<
  DirectPartitionChildForeignKeyRow[]
> {
  const { rows } = await read<DirectPartitionChildForeignKeyRow>(
    `/* getDirectPartitionChildForeignKeyRows */
      SELECT
        owner_table.relname AS owner_table_name,
        foreign_key.conname AS constraint_name,
        target_child.relname AS target_child_table_name,
        target_parent.relname AS target_parent_table_name
      FROM pg_constraint foreign_key
      JOIN pg_class owner_table ON owner_table.oid = foreign_key.conrelid
      JOIN pg_namespace owner_namespace ON owner_namespace.oid = owner_table.relnamespace
      JOIN pg_inherits target_inheritance ON target_inheritance.inhrelid = foreign_key.confrelid
      JOIN pg_class target_child ON target_child.oid = target_inheritance.inhrelid
      JOIN pg_namespace target_child_namespace ON target_child_namespace.oid = target_child.relnamespace
      JOIN pg_class target_parent ON target_parent.oid = target_inheritance.inhparent
      WHERE owner_namespace.nspname = 'public'
        AND target_child_namespace.nspname = 'public'
        AND foreign_key.contype = 'f'
        AND foreign_key.conparentid = 0
      ORDER BY owner_table_name, constraint_name, target_child_table_name`,
  )
  return rows
}

export async function getInboundPartitionForeignKeys() {
  const { rows } = await read<{
    source_table: string
    constraint_name: string
    target_table: string
    source_columns: string[]
    target_columns: string[]
    source_is_partitioned: boolean
  }>(
    `/* getInboundPartitionForeignKeys */
      SELECT source.relname AS source_table, foreign_key.conname AS constraint_name,
        target.relname AS target_table,
        (source.relkind = 'p') AS source_is_partitioned,
        ARRAY(SELECT attribute.attname::text
          FROM unnest(foreign_key.conkey) WITH ORDINALITY AS key(attnum, position)
          JOIN pg_attribute attribute
            ON attribute.attrelid = foreign_key.conrelid AND attribute.attnum = key.attnum
          ORDER BY key.position) AS source_columns,
        ARRAY(SELECT attribute.attname::text
          FROM unnest(foreign_key.confkey) WITH ORDINALITY AS key(attnum, position)
          JOIN pg_attribute attribute
            ON attribute.attrelid = foreign_key.confrelid AND attribute.attnum = key.attnum
          ORDER BY key.position) AS target_columns
       FROM pg_constraint foreign_key
      JOIN pg_class source ON source.oid = foreign_key.conrelid
      JOIN pg_namespace source_namespace ON source_namespace.oid = source.relnamespace
      JOIN pg_class target ON target.oid = foreign_key.confrelid
      JOIN pg_namespace target_namespace ON target_namespace.oid = target.relnamespace
      WHERE foreign_key.contype = 'f' AND foreign_key.conparentid = 0
        AND source.relkind IN ('r', 'p') AND NOT source.relispartition AND target.relkind = 'p'
        AND source_namespace.nspname = 'public' AND target_namespace.nspname = 'public'`,
  )
  return rows
}

export async function getTablePrimaryKeyColumns(
  tables: readonly string[],
): Promise<Map<string, string[]>> {
  const { rows } = await read<{ table_name: string; columns: string[] }>(
    `/* getTablePrimaryKeyColumns */
      SELECT tbl.relname AS table_name,
        ARRAY(SELECT attribute.attname::text
          FROM unnest(pk.conkey) WITH ORDINALITY AS key(attnum, position)
          JOIN pg_attribute attribute
            ON attribute.attrelid = pk.conrelid AND attribute.attnum = key.attnum
          ORDER BY key.position) AS columns
      FROM pg_constraint pk
      JOIN pg_class tbl ON tbl.oid = pk.conrelid
      JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
      WHERE pk.contype = 'p'
        AND pk.conparentid = 0
        AND NOT tbl.relispartition
        AND ns.nspname = 'public'
        AND tbl.relname = ANY($1::text[])`,
    [tables],
  )
  return new Map(rows.map(row => [row.table_name, row.columns]))
}

export async function getPartitionKeyDefinitions(
  tables: readonly string[],
): Promise<Map<string, string>> {
  const { rows } = await read<{ table_name: string; partition_key: string }>(
    `/* getPartitionKeyDefinitions */
      SELECT tbl.relname AS table_name,
        pg_get_partkeydef(tbl.oid) AS partition_key
      FROM pg_class tbl
      JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
      WHERE ns.nspname = 'public'
        AND tbl.relkind = 'p'
        AND tbl.relname = ANY($1::text[])`,
    [tables],
  )
  return new Map(rows.map(row => [row.table_name, row.partition_key]))
}
