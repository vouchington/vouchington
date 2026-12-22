import { fileURLToPath } from 'node:url'
import { generatePostgresCatalog, resolveConfig } from 'no-mistakes'
import { buildSharedContext } from 'vouchington-tooling/shared-context'

import { buildSchemaSnapshot } from '../backend/data-stores/psql/schema-snapshot/build-snapshot.mts'
import { readSchemaCatalog } from '../backend/data-stores/psql/schema-snapshot/catalog-queries.mts'
import {
  noMistakesCatalogOptions,
  writeNoMistakesCatalog,
} from '../backend/data-stores/psql/schema-snapshot/no-mistakes-catalog.mts'
import { close } from '../backend/data-stores/psql/runtime.mts'
import { checkMigratedSchema } from '../static-code-analysis/repo-file-policy/check-migrated-schema.mts'
import { checkViewRequiredPredicates } from '../static-code-analysis/repo-file-policy/view-required-predicates-no-mistakes.mts'
import { topicMergeForeignKeyFailures } from './check-topic-merge-foreign-keys.mts'
import { checkGeneratedDdlInserts } from './validate-generated-ddl-inserts.mts'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

try {
  const ctx = await buildSharedContext(repoRoot)
  if (!ctx.isInsideGitRepo) throw new Error(`Expected a git worktree at ${repoRoot}`)
  const schema = buildSchemaSnapshot(await readSchemaCatalog())
  const catalog = await generatePostgresCatalog(noMistakesCatalogOptions)
  if (process.env.WRITE_POSTGRES_CATALOG === 'true') {
    await writeNoMistakesCatalog({
      catalog,
      root: fileURLToPath(new URL('../backend/data-stores/psql/schema-snapshot/', import.meta.url)),
    })
  }
  const declaredConfig = await resolveConfig({ root: repoRoot, view: 'declared' })
  const errors = [
    ...topicMergeForeignKeyFailures(schema),
    ...checkViewRequiredPredicates(schema, declaredConfig),
    ...(await checkGeneratedDdlInserts(catalog)),
    ...(await checkMigratedSchema({
      repoRoot,
      trackedFiles: [...ctx.trackedFiles],
      schema,
      declaredConfig,
      enforceCatalogFreshness: true,
    })),
  ]
  if (errors.length > 0) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
} finally {
  await close()
}
