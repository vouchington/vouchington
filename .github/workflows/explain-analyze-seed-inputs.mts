import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { cruise } from 'dependency-cruiser'

// Include the writers that run before prepare-postgres dumps the database, then
// the writers that run against the restored dump before it becomes a snapshot.
const seedEntryPoints = [
  'backend/data-stores/psql/migrate.mts',
  'backend/scripts/data-retention/check-retained-relation-bootstrap.mts',
  'backend/test-helpers/prepare-ai-usage-date-partitions.mts',
  'backend/scripts/check-rss-feed-crawl-tiers.mts',
  'backend/scripts/seeds/dev-seed.mts',
  'backend/scripts/explain-analyze/seed.mts',
]

// SQL migrations, fixture data, and scripts run by Actions can be read without a JS import.
const seedFilePatterns = [
  '.github/workflows/explain-analyze.yml',
  '.github/workflows/explain-analyze-*.sh',
  '.github/workflows/explain-analyze-seed-inputs.mts',
  '.github/workflows/prepare-postgres.yml',
  '.github/actions/setup-backend',
  '.github/actions/start-valkey',
  '.github/actions/download-artifact',
  'ci/build-infra/start-valkey.sh',
  'backend/data-stores/psql',
  'backend/scripts/explain-analyze/seed-data',
  'backend/scripts/seeds',
  'backend/tsconfig.json',
  // syncLocalArticles reads these from disk. Topic CSVs are the other seed files read that way.
  'articles/*.md',
  'seed/*-topics.csv',
  '.nvmrc',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
]
const installedPackagePath = String.raw`(^|/)node_modules/`

class UnresolvedSeedImportError extends Error {
  readonly code = 'UNRESOLVED_SEED_IMPORT'
}

export async function listExplainSeedInputs(entryPoints = seedEntryPoints): Promise<string[]> {
  const { output } = await cruise(
    entryPoints,
    {
      doNotFollow: { path: installedPackagePath },
      tsConfig: { fileName: 'backend/tsconfig.json' },
      moduleSystems: ['es6', 'cjs'],
    },
    {
      exportsFields: ['exports'],
      conditionNames: ['node', 'import', 'require', 'default'],
      mainFields: ['main'],
    },
  )
  if (typeof output === 'string') throw new Error('Expected a seed import graph')
  const modulePaths = output.modules.flatMap(module => {
    if (module.couldNotResolve)
      throw new UnresolvedSeedImportError(`Cannot resolve seed import ${module.source}`)
    // Workspace links resolve to source files. The lockfile covers installed packages.
    return module.coreModule || module.matchesDoNotFollow ? [] : [module.source]
  })
  for (const entryPoint of entryPoints) {
    if (!modulePaths.includes(entryPoint)) throw new Error(`Missing seed entry point ${entryPoint}`)
  }
  const trackedFiles = execFileSync('git', ['ls-files', '-z', '--', ...seedFilePatterns], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean)
  return [...new Set([...trackedFiles, ...modulePaths])].toSorted()
}

if (import.meta.main) {
  const files = await listExplainSeedInputs()
  const digest = createHash('sha256')
  for (const file of files) {
    if (isAbsolute(file) || file.startsWith('../'))
      throw new Error(`Seed input outside repo: ${file}`)
    digest
      .update(file)
      .update('\0')
      .update(createHash('sha256').update(readFileSync(file)).digest())
  }
  console.error(`Hashed ${files.length} EXPLAIN seed inputs`)
  console.log(`digest=${digest.digest('hex')}`)
}
