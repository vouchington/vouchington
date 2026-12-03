import type { Stats } from 'node:fs'
import { lstat, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PostgresCatalog, PostgresCatalogOptions } from 'no-mistakes'
import { stableStringify } from '@modules/utils/stable-stringify'

const NO_MISTAKES_CATALOG_FILE = 'no-mistakes-catalog.json'

/**
 * The deployed application database name. The catalog records it as `currentDatabase`, which no-mistakes
 * treats as the local database for database-qualified references. App SQL never qualifies a
 * reference, so the value changes no finding; fixing it makes a per-worktree database
 * (`voucha-<hash>`) and CI's `postgres` database generate identical bytes.
 */
const NO_MISTAKES_CATALOG_DATABASE = 'voucha'

export const noMistakesCatalogOptions = {
  connectionEnv: 'DATABASE_URL',
  schema: 'public',
  coverage: 'complete',
  currentDatabase: NO_MISTAKES_CATALOG_DATABASE,
} as const satisfies PostgresCatalogOptions

export function readNoMistakesCatalog(
  generate: (options: PostgresCatalogOptions) => Promise<PostgresCatalog>,
): Promise<PostgresCatalog> {
  return generate(noMistakesCatalogOptions)
}

export function requireCatalogDatabaseUrl(databaseUrl = process.env.DATABASE_URL): string {
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is required to generate backend/data-stores/psql/schema-snapshot/no-mistakes-catalog.json. ' +
        'Run `./dev/initialize backend` (or pass DATABASE_URL for a migrated PostgreSQL 18 database) and retry.',
    )
  }
  return databaseUrl
}

function unsafeCatalogPath(path: string): Error {
  return new Error(`Unsafe generated PostgreSQL schema snapshot path: ${path}`)
}

async function lstatOrNull(path: string): Promise<Stats | null> {
  /* v8 ignore start -- non-ENOENT stat failures are host-specific */
  return lstat(path).catch((err: unknown) => {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return null
    throw err
  })
  /* v8 ignore stop */
}

async function assertSafeCatalogTarget(root: string, path: string): Promise<void> {
  const rootStatus = await lstat(root)
  if (rootStatus.isSymbolicLink() || !rootStatus.isDirectory()) throw unsafeCatalogPath(root)
  const status = await lstatOrNull(path)
  if (status === null) return
  if (status.isSymbolicLink() || !status.isFile()) throw unsafeCatalogPath(path)
}

async function replaceFile(path: string, content: string): Promise<void> {
  const temporaryDirectory = await mkdtemp(join(dirname(path), '.schema-snapshot-'))
  try {
    await writeFile(join(temporaryDirectory, 'contents'), content)
    await rename(join(temporaryDirectory, 'contents'), path)
  } finally {
    await rm(temporaryDirectory, { force: true, recursive: true })
  }
}

export async function writeNoMistakesCatalog({
  catalog,
  root,
}: {
  catalog: PostgresCatalog
  root: string
}): Promise<string> {
  const path = join(root, NO_MISTAKES_CATALOG_FILE)
  await assertSafeCatalogTarget(root, path)
  await replaceFile(path, stableStringify(catalog))
  return path
}

/* v8 ignore start -- live-DB generation has no unit test; exercised by CI and local no-mistakes runs. */
export async function generateNoMistakesCatalog({
  migrate = false,
  root = import.meta.dirname,
}: { migrate?: boolean; root?: string } = {}): Promise<string> {
  requireCatalogDatabaseUrl()
  if (migrate) {
    const { applyAllMigrations } = await import('../migrate.mts')
    const { close } = await import('../runtime.mts')
    try {
      await applyAllMigrations()
    } finally {
      await close()
    }
  }
  const { generatePostgresCatalog } = await import('no-mistakes')
  const catalog = await readNoMistakesCatalog(generatePostgresCatalog)
  return writeNoMistakesCatalog({ catalog, root })
}

if (import.meta.main) {
  const migrate = process.argv.includes('--migrate')
  const outputPath = await generateNoMistakesCatalog({ migrate })
  console.log(`no-mistakes PostgreSQL catalog written to ${outputPath}.`)
  process.exit(0)
}
/* v8 ignore stop */
