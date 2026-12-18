import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { SchemaSnapshot } from '@vouchington/postgres/pg-schema-snapshot'
import type { DeclaredConfig } from 'no-mistakes'
import { checkRelationalStorage } from 'vouchington-tooling/relational-storage'
import { initSqlAst } from 'vouchington-tooling/sql-ast'
import { checkExtraGeneratedColumnsFreshness } from './extra-generated-columns-freshness.mts'
import { migrationTableNames } from './migration-table-policy.mts'
import { checkMonetarySnapshot } from './monetary-contract-guard.mts'
import { RELATIONAL_STORAGE_CATALOG } from './relational-storage-catalog.mts'
import {
  checkSchemaAllowlistFreshness,
  schemaAllowlistModules,
} from './schema-allowlist-freshness.mts'

export async function checkMigratedSchema({
  repoRoot,
  trackedFiles,
  schema,
  declaredConfig,
  enforceCatalogFreshness,
}: {
  repoRoot: string
  trackedFiles: string[]
  schema: SchemaSnapshot
  declaredConfig: DeclaredConfig
  enforceCatalogFreshness: boolean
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
  errors.push(
    ...checkRelationalStorage(schema, {
      snapshotPath: 'static-code-analysis/repo-file-policy/relational-storage-catalog.mts',
      catalog: RELATIONAL_STORAGE_CATALOG,
      enforceCatalogFreshness,
    }),
  )
  errors.push(...checkSchemaAllowlistFreshness(existingFiles, schema, schemaAllowlistModules))
  return errors
}
