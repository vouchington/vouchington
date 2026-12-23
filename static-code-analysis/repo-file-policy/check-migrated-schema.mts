import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DeclaredConfig, PostgresCompleteCatalog } from 'no-mistakes'
import { initSqlAst } from 'vouchington-tooling/sql-ast'
import { checkExtraGeneratedColumnsFreshness } from './extra-generated-columns-freshness.mts'
import { migrationTableNames } from './migration-table-policy.mts'
import { checkMonetarySnapshot } from './monetary-contract-guard.mts'
import {
  checkSchemaAllowlistFreshness,
  schemaAllowlistModules,
} from './schema-allowlist-freshness.mts'

export async function checkMigratedSchema({
  repoRoot,
  trackedFiles,
  schema,
  declaredConfig,
}: {
  repoRoot: string
  trackedFiles: string[]
  schema: PostgresCompleteCatalog
  declaredConfig: DeclaredConfig
}): Promise<string[]> {
  await initSqlAst()
  const errors: string[] = []
  const existingFiles = trackedFiles.filter(file => existsSync(join(repoRoot, file)))
  const migrationCreateTableNames = migrationTableNames(repoRoot, existingFiles)
  errors.push(
    ...(await checkExtraGeneratedColumnsFreshness(
      repoRoot,
      trackedFiles,
      schema,
      migrationCreateTableNames,
      declaredConfig,
    )),
  )
  errors.push(...checkCompositeReferences(schema.tables))
  errors.push(...checkMonetarySnapshot(schema))
  errors.push(...checkSchemaAllowlistFreshness(existingFiles, schema, schemaAllowlistModules))
  return errors
}

// postgres-relational-storage exempts composite keys (jongleberry/no-mistakes#8653).
export function checkCompositeReferences(tables: PostgresCompleteCatalog['tables']): string[] {
  const errors: string[] = []
  for (const [table, facts] of Object.entries(tables)) {
    const key = facts.primaryKey?.columns
    if (!key || key.length < 2) continue
    for (const name of key) {
      if (facts.columns[name]?.dataType !== 'uuid') continue
      if (!name.endsWith('_id') && !name.endsWith('_uuid')) continue
      // The attempt token is allocated by the worker and has no owning row.
      if (table === 'user_data_request_attempts' && name === 'processing_attempt_id') continue
      if (Object.values(facts.foreignKeys).some(fk => fk.columns.includes(name))) continue
      errors.push(`::error::${table}.${name} needs a foreign key in the composite primary key`)
    }
  }
  return errors
}
