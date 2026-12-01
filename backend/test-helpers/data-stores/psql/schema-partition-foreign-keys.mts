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

export async function getNonPartitionedToPartitionedForeignKeys() {
  const { rows } = await read<{
    source_table: string
    constraint_name: string
    target_table: string
    source_columns: string[]
    target_columns: string[]
  }>(
    `/* getNonPartitionedToPartitionedForeignKeys */
      SELECT source.relname AS source_table, foreign_key.conname AS constraint_name,
        target.relname AS target_table,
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
        AND source.relkind = 'r' AND NOT source.relispartition AND target.relkind = 'p'
        AND source_namespace.nspname = 'public' AND target_namespace.nspname = 'public'`,
  )
  return rows
}
