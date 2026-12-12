import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readNoMistakesCatalog, writeNoMistakesCatalog } from './no-mistakes-catalog.mts'
import type { PostgresCatalog, PostgresCatalogOptions } from 'no-mistakes'

const NO_MISTAKES_CATALOG_FILE = 'no-mistakes-catalog.json'
const NO_MISTAKES_CATALOG_DATABASE = 'voucha'

const catalog: PostgresCatalog = {
  formatVersion: 2,
  coverage: 'complete',
  schema: 'public',
  currentDatabase: NO_MISTAKES_CATALOG_DATABASE,
  tables: {},
  functions: {},
  enums: { statuses: { values: ['open', 'closed'] } },
  views: {},
}

describe('no-mistakes catalog', () => {
  const roots: string[] = []

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'no-mistakes-catalog-'))
    roots.push(root)
    return root
  }

  afterEach(async () => {
    await Promise.all(roots.splice(0).map(root => rm(root, { force: true, recursive: true })))
  })

  it('asks for the complete public-schema catalog under the fixed application database name', async () => {
    const generate = vi.fn<(options: PostgresCatalogOptions) => Promise<PostgresCatalog>>(() =>
      Promise.resolve(catalog),
    )

    await expect(readNoMistakesCatalog(generate)).resolves.toBe(catalog)

    expect(generate).toHaveBeenCalledExactlyOnceWith({
      lockTimeout: 55,
      connectionEnv: 'DATABASE_URL',
      schema: 'public',
      coverage: 'complete',
      currentDatabase: 'voucha',
    })
  })

  it('writes the catalog in formatted, key-sorted form', async () => {
    const root = await tempRoot()
    await writeNoMistakesCatalog({ catalog, root })

    const written = await readFile(join(root, NO_MISTAKES_CATALOG_FILE), 'utf8')
    expect(written).toMatch(/^\{\n {2}"coverage": "complete",\n/)
    const parsed: PostgresCatalog = JSON.parse(written)
    expect(Object.keys(parsed)).toEqual(Object.keys(catalog).toSorted())
    expect(parsed).toEqual(catalog)
    expect(await readdir(root)).toEqual([NO_MISTAKES_CATALOG_FILE])
  })

  it('replaces stale catalog contents', async () => {
    const root = await tempRoot()
    const path = join(root, NO_MISTAKES_CATALOG_FILE)
    await writeFile(path, '{}\n')

    await writeNoMistakesCatalog({ catalog, root })

    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(catalog)
  })

  it('does not follow a symlinked catalog', async () => {
    const root = await tempRoot()
    const sentinelRoot = await tempRoot()
    const sentinelPath = join(sentinelRoot, 'target.json')
    const sentinel = 'Do not touch this file.\n'
    await writeFile(sentinelPath, sentinel)
    await symlink(sentinelPath, join(root, NO_MISTAKES_CATALOG_FILE))

    await expect(writeNoMistakesCatalog({ catalog, root })).rejects.toThrow(
      'Unsafe generated no-mistakes catalog path',
    )
    await expect(readFile(sentinelPath, 'utf8')).resolves.toBe(sentinel)
  })

  it('rejects a symlinked or missing catalog directory', async () => {
    const parent = await tempRoot()
    const target = await tempRoot()
    await symlink(target, join(parent, 'linked'))

    await expect(writeNoMistakesCatalog({ catalog, root: join(parent, 'linked') })).rejects.toThrow(
      'Unsafe generated no-mistakes catalog path',
    )
    await expect(writeNoMistakesCatalog({ catalog, root: join(parent, 'absent') })).rejects.toThrow(
      /ENOENT/,
    )
    expect(await readdir(target)).toEqual([])
  })

  it('rejects a catalog path that is not a regular file', async () => {
    const root = await tempRoot()
    await mkdir(join(root, NO_MISTAKES_CATALOG_FILE))

    await expect(writeNoMistakesCatalog({ catalog, root })).rejects.toThrow(
      'Unsafe generated no-mistakes catalog path',
    )
  })
})
