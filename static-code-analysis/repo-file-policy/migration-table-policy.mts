import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { extractCreateTableMetadata, lineOfUtf8ByteOffset } from 'vouchington-tooling/sql-ast'

function* migrationTables(repoRoot: string, trackedFiles: readonly string[]) {
  for (const file of trackedFiles) {
    if (!file.startsWith('backend/data-stores/psql/migrations/') || !file.endsWith('.sql')) continue
    const content = readFileSync(join(repoRoot, file), 'utf8')
    for (const table of extractCreateTableMetadata(content)) {
      yield { file, content, ...table }
    }
  }
}

export function migrationTableNames(
  repoRoot: string,
  trackedFiles: readonly string[],
): Set<string> {
  return new Set(migrationTables(repoRoot, trackedFiles).map(table => table.tableName))
}

/** Reject stored polymorphic targets in migration source. */
export function checkMigrationTables(repoRoot: string, trackedFiles: readonly string[]): string[] {
  const errors: string[] = []
  for (const { file, content, columns } of migrationTables(repoRoot, trackedFiles)) {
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
  return errors
}
