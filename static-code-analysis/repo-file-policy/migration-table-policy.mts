import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { extractCreateTableMetadata, lineOfUtf8ByteOffset } from 'vouchington-tooling/sql-ast'

/** Reject stored polymorphic targets and collect migration tables for generated-column freshness. */
export function checkMigrationTables(
  repoRoot: string,
  trackedFiles: readonly string[],
  errors: string[],
): Set<string> {
  const tableNames = new Set<string>()
  for (const file of trackedFiles) {
    if (!file.startsWith('backend/data-stores/psql/migrations/') || !file.endsWith('.sql')) continue

    const content = readFileSync(join(repoRoot, file), 'utf8')
    for (const { tableName, columns } of extractCreateTableMetadata(content)) {
      tableNames.add(tableName)
      const entityType = columns.find(column => column.name === 'entity_type')
      const entityId = columns.find(column => column.name === 'entity_id')
      if (!entityType || !entityId) continue
      if (
        [entityType, entityId].some(column =>
          column.constraints.some(constraint => constraint.contype === 'CONSTR_GENERATED'),
        )
      )
        continue

      const line = lineOfUtf8ByteOffset(content, entityType.location ?? 0)
      errors.push(
        `::error file=${file},line=${line}::polymorphic entity_type/entity_id targets are forbidden; use concrete nullable foreign keys with an exact-one-target check`,
      )
    }
  }
  return tableNames
}
