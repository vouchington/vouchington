import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SharedContext } from 'vouchington-tooling/shared-context'

import { discoverPublicPostReaders } from './post-publication-reader-inventory-source.mts'
import { checkPostPublicationReaderInventory } from './post-publication-reader-inventory.mts'
import {
  canonicalBuilder,
  inventoryPath,
} from './post-publication-reader-inventory.test-support.mts'

const SQL_IMPORT = "import sql from 'sql-template-strings'\n"
const READER = `${SQL_IMPORT}export const query = sql\`SELECT posts.id FROM posts\``
const SEARCH = 'backend/services/posts/search'

describe('public post reader discovery', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'voucha-post-readers-'))
  })

  afterEach(() => rm(root, { force: true, recursive: true }))

  async function makeContext(files: Record<string, string>): Promise<SharedContext> {
    await Promise.all(
      Object.entries(files).map(async ([path, content]) => {
        await mkdir(dirname(join(root, path)), { recursive: true })
        await writeFile(join(root, path), content)
      }),
    )
    return {
      repoRoot: root,
      isInsideGitRepo: true,
      trackedFiles: Object.keys(files),
      trackedFileSet: new Set(Object.keys(files)),
      readTrackedFile: path => files[path] ?? null,
    }
  }

  it.each([
    ['a query on posts', READER],
    [
      'a join on the posts view',
      `${SQL_IMPORT}sql\`SELECT v.id FROM users u JOIN view_posts v ON true\``,
    ],
    ['a query on story posts', `${SQL_IMPORT}sql\`SELECT s.post_id FROM story_posts s\``],
    [
      'SQL appended in a callback',
      `${SQL_IMPORT}export function build(ids: string[]) {
  const query = sql\`SELECT 1\`
  ids.forEach(id => {
    query.append(sql\` UNION ALL SELECT 1 FROM posts p WHERE p.id = \${id}\`)
  })
  return query
}`,
    ],
    [
      'a plain string run by a transaction',
      `import type { TransactionQuery } from '@data-stores/psql'
export const load = (query: TransactionQuery) => query('SELECT p.id FROM posts p')`,
    ],
    [
      'a fragment that only names post columns',
      `${SQL_IMPORT}export const filter = sql\`posts.deleted_at IS NULL\``,
    ],
  ])('finds %s', async (_title, source) => {
    const path = `${SEARCH}/reader.mts`
    await expect(discoverPublicPostReaders(await makeContext({ [path]: source }))).resolves.toEqual(
      [path],
    )
  })

  it.each([
    ['another table', `${SQL_IMPORT}sql\`SELECT users.id FROM users\``],
    ['a write', `${SQL_IMPORT}sql\`INSERT INTO posts (id) VALUES (1)\``],
    ['a comment about posts', '// SELECT posts.id FROM posts, built with sql elsewhere'],
    ['cached posts', 'export const respond = (cachedPosts: unknown) => cachedPosts'],
  ])('ignores %s', async (_title, source) => {
    const context = await makeContext({ [`${SEARCH}/other.mts`]: source })
    await expect(discoverPublicPostReaders(context)).resolves.toEqual([])
  })

  it('looks only at production files in the public scopes', async () => {
    const context = await makeContext({
      'backend/services/posts/metrics.mts': READER,
      'backend/services/posts/metrics-batch.mts': READER,
      'backend/services/posts/private.mts': READER,
      [`${SEARCH}/reader.test.mts`]: READER,
      [`${SEARCH}/__tests__/fixture.mts`]: READER,
    })
    await expect(discoverPublicPostReaders(context)).resolves.toEqual([
      'backend/services/posts/metrics.mts',
      'backend/services/posts/metrics-batch.mts',
    ])
  })

  it('fails on a file it cannot read instead of skipping it', async () => {
    const path = `${SEARCH}/broken.mts`
    const context = await makeContext({ [path]: 'export const = sql`SELECT 1 FROM posts`' })
    await expect(discoverPublicPostReaders(context)).rejects.toThrow(`${path}:1: parse-error`)
  })

  it.each([`${SEARCH}/new-reader.mts`, 'backend/api/v1/posts/new-reader.mts'])(
    'rejects the unclassified reader %s',
    async path => {
      const context = await makeContext({
        [inventoryPath]: JSON.stringify({
          version: 1,
          canonical_builder: canonicalBuilder,
          implemented: [{ path: 'backend/direct.mts', classification: 'direct-sql' }],
          classified_exceptions: [],
        }),
        'backend/direct.mts':
          "import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'\nquery.append(buildDirectPostEligibilityFilter())",
        [path]: READER,
      })
      await expect(checkPostPublicationReaderInventory(context)).resolves.toEqual([
        `${inventoryPath}: unclassified public post reader ${path}`,
      ])
    },
  )
})
