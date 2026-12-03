import type { Stats } from 'node:fs'
import { lstat, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  generatePostgresCatalog,
  type PostgresCatalog,
  type PostgresCatalogOptions,
} from 'no-mistakes'
import { format as formatWithOxfmt } from 'oxfmt'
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

export type CatalogFormatter = (path: string, raw: string) => Promise<string>

export function readNoMistakesCatalog(
  generate: (options: PostgresCatalogOptions) => Promise<PostgresCatalog>,
): Promise<PostgresCatalog> {
  return generate(noMistakesCatalogOptions)
}

function unsafeCatalogPath(path: string): Error {
  return new Error(`Unsafe generated no-mistakes catalog path: ${path}`)
}

async function lstatOrNull(path: string): Promise<Stats | null> {
  /* v8 ignore start -- non-ENOENT stat failures are host-specific */
  return lstat(path).catch((err: unknown) => {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return null
    throw err
  })
  /* v8 ignore stop */
}

async function readExisting(root: string, path: string): Promise<string | null> {
  const rootStatus = await lstat(root)
  if (rootStatus.isSymbolicLink() || !rootStatus.isDirectory()) throw unsafeCatalogPath(root)
  const status = await lstatOrNull(path)
  if (status === null) return null
  if (status.isSymbolicLink() || !status.isFile()) throw unsafeCatalogPath(path)
  return readFile(path, 'utf8')
}

async function replaceFile(path: string, content: string): Promise<void> {
  const temporaryDirectory = await mkdtemp(join(dirname(path), '.no-mistakes-catalog-'))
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
  format,
  check = false,
}: {
  catalog: PostgresCatalog
  root: string
  format: CatalogFormatter
  check?: boolean
}): Promise<void> {
  const path = join(root, NO_MISTAKES_CATALOG_FILE)
  const content = await format(path, stableStringify(catalog))
  const existing = await readExisting(root, path)
  if (existing === content) return
  if (!check) return replaceFile(path, content)
  throw new Error(
    'The no-mistakes PostgreSQL catalog is stale. Regenerate it against a PostgreSQL 18 database ' +
      "(matching CI's digest-pinned pgvector/pgvector:pg18 image) by running " +
      `\`pnpm run db:no-mistakes-catalog\` and commit the result:\n- ${path}`,
  )
}

/* v8 ignore start -- the live database CLI is exercised by prepare-postgres. */
if (import.meta.main) {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a freshly migrated database')
  await writeNoMistakesCatalog({
    catalog: await readNoMistakesCatalog(generatePostgresCatalog),
    root: import.meta.dirname,
    check: process.argv.includes('--check'),
    format: async (path, raw) => {
      const result = await formatWithOxfmt(path, raw)
      if (result.errors.length > 0) {
        throw new Error(
          `oxfmt failed to format ${path}:\n${result.errors.map(error => error.message).join('\n')}`,
        )
      }
      return result.code
    },
  })
}
/* v8 ignore stop */
