import type { PostgresCompleteCatalog } from 'no-mistakes'

export function emptySchemaSnapshot(
  tables: PostgresCompleteCatalog['tables'] = {},
): PostgresCompleteCatalog {
  return {
    formatVersion: 2,
    tables,
    views: {},
    enums: {},
    extensions: {},
    functions: {},
    coverage: 'complete',
    schema: 'public',
  }
}

export function partitionedSnapshotTable(): PostgresCompleteCatalog['tables'][string] {
  return {
    columns: {},
    relationKind: 'partitioned table',
    primaryKey: null,
    uniqueConstraints: {},
    checkConstraints: {},
    foreignKeys: {},
    indexes: {},
    triggers: {},
    comment: null,
    physicalPartition: { key: 'RANGE (id)' },
  }
}
