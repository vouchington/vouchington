import { fileURLToPath } from 'node:url'

import type { PostgresCompleteCatalog } from 'no-mistakes'

import { findFirstUnguardedInsertViolation } from './generated-ddl-inserts/generated-ddl-insert-invariants.mts'
import { loadGeneratedConfigDrivenSql } from './generated-ddl-inserts/load-generated-config-driven-sql.mts'
import { createSchemaSnapshotFacts } from './generated-ddl-inserts/schema-snapshot-facts.mts'

const configDrivenDir = fileURLToPath(
  new URL('../backend/data-stores/psql/config-driven/', import.meta.url),
)

export async function checkGeneratedDdlInserts(
  catalog: PostgresCompleteCatalog,
): Promise<string[]> {
  const schemaFacts = await createSchemaSnapshotFacts(catalog)
  const generatedSql = await loadGeneratedConfigDrivenSql(configDrivenDir)
  const violations = await Promise.all(
    generatedSql.map(async ({ file, sql }) => ({
      file,
      violation: await findFirstUnguardedInsertViolation(sql, schemaFacts),
    })),
  )
  return violations.flatMap(({ file, violation }) =>
    violation === null ? [] : [`${file}: ${violation}`],
  )
}
