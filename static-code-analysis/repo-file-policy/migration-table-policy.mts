import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePostgresSql } from 'no-mistakes'

async function migrationTables(repoRoot: string, trackedFiles: readonly string[]) {
  const sources = trackedFiles.flatMap(fileName => {
    if (!fileName.startsWith('backend/data-stores/psql/migrations/') || !fileName.endsWith('.sql'))
      return []
    return [{ fileName, sql: readFileSync(join(repoRoot, fileName), 'utf8') }]
  })
  const facts = await parsePostgresSql(sources)
  return facts.flatMap(({ fileName, diagnostics, statements }) => {
    if (diagnostics.length > 0) throw new Error(`${fileName}: ${diagnostics[0].message}`)
    return statements.flatMap(statement =>
      statement.kind === 'createTable' ? [{ file: fileName, statement }] : [],
    )
  })
}

export async function migrationTableNames(
  repoRoot: string,
  trackedFiles: readonly string[],
): Promise<Set<string>> {
  const tables = await migrationTables(repoRoot, trackedFiles)
  return new Set(tables.map(({ statement }) => statement.table.parts.at(-1)!.identity))
}

/** Reject stored polymorphic targets in migration source. */
export async function checkMigrationTables(
  repoRoot: string,
  trackedFiles: readonly string[],
): Promise<string[]> {
  const errors: string[] = []
  for (const { file, statement } of await migrationTables(repoRoot, trackedFiles)) {
    const entityType = statement.columns.find(column => column.name.identity === 'entity_type')
    const entityId = statement.columns.find(column => column.name.identity === 'entity_id')
    if (!entityType || !entityId || entityType.generated || entityId.generated) continue
    const line = entityType.span?.start.line ?? statement.span.start.line
    errors.push(
      `::error file=${file},line=${line}::polymorphic entity_type/entity_id targets are forbidden; use concrete nullable foreign keys with an exact-one-target check`,
    )
  }
  return errors
}
