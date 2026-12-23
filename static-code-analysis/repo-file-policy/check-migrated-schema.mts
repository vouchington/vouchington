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
  errors.push(...checkMonetarySnapshot(schema))
  errors.push(...checkSchemaAllowlistFreshness(existingFiles, schema, schemaAllowlistModules))
  return errors
}
