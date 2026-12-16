import { beforeAll, describe, expect, it } from 'vitest'
import { initSqlAst } from 'vouchington-tooling/sql-ast'
import { checkPostPublicationReaderInventory } from './post-publication-reader-inventory.mts'
import { discoverPublicPostReaders } from './post-publication-reader-inventory-source.mts'
import {
  canonicalBuilder,
  inventoryPath,
  makeContext,
} from './post-publication-reader-inventory.test-support.mts'

describe('post-publication reader inventory', () => {
  beforeAll(() => initSqlAst())

  it('accepts a correlated eligibility EXISTS clause appended to its reader query', () => {
    const direct = `import { read } from '@data-stores/psql'
const query = sql\`
            SELECT p.id
            FROM posts p
            WHERE p.deleted_at IS NULL
          \`
query.append(sql\`
  AND EXISTS (
    SELECT 1
    FROM view_public_post_eligibility eligibility
    WHERE eligibility.post_id = p.id
  )
\`)
read(query)`
    const errors = checkPostPublicationReaderInventory(
      makeContext(
        {
          version: 1,
          canonical_builder: canonicalBuilder,
          implemented: [{ path: 'backend/direct.mts', classification: 'public-view' }],
          classified_exceptions: [],
        },
        { direct },
      ),
    )
    expect(errors).toEqual([])
  })

  it('rejects an unclassified reader added to a public surface', () => {
    const unclassified = 'backend/services/posts/search/new-reader.mts'
    const errors = checkPostPublicationReaderInventory(
      makeContext(
        {
          version: 1,
          canonical_builder: canonicalBuilder,
          implemented: [{ path: 'backend/direct.mts', classification: 'direct-sql' }],
          classified_exceptions: [],
        },
        { extra: [unclassified, 'const query = sql`SELECT posts.id FROM posts`'] },
      ),
    )
    expect(errors).toContain(`${inventoryPath}: unclassified public post reader ${unclassified}`)
  })

  it('rejects an unclassified post reader added to an API route', () => {
    const unclassified = 'backend/api/v1/posts/new-reader.mts'
    const errors = checkPostPublicationReaderInventory(
      makeContext(
        {
          version: 1,
          canonical_builder: canonicalBuilder,
          implemented: [{ path: 'backend/direct.mts', classification: 'direct-sql' }],
          classified_exceptions: [],
        },
        { extra: [unclassified, 'const query = sql`SELECT posts.id FROM posts`'] },
      ),
    )
    expect(errors).toContain(`${inventoryPath}: unclassified public post reader ${unclassified}`)
  })

  it('discovers post metrics readers outside the search subtree', () => {
    const context = makeContext(
      {
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [{ path: 'backend/direct.mts', classification: 'direct-sql' }],
        classified_exceptions: [],
      },
      {
        extras: [
          ['backend/services/posts/metrics.mts', 'const query = sql`SELECT posts.id FROM posts`'],
          [
            'backend/services/posts/metrics-batch.mts',
            'const query = sql`SELECT posts.id FROM posts`',
          ],
        ],
      },
    )
    expect(discoverPublicPostReaders(context)).toEqual([
      'backend/services/posts/metrics.mts',
      'backend/services/posts/metrics-batch.mts',
    ])
  })

  it('rejects duplicate and untracked migration paths', () => {
    const errors = checkPostPublicationReaderInventory(
      makeContext({
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [
          { path: 'backend/missing.mts', classification: 'direct-sql' },
          { path: 'backend/missing.mts', classification: 'direct-sql' },
        ],
        classified_exceptions: [],
      }),
    )
    expect(errors).toContain(
      `${inventoryPath}: implemented references untracked path backend/missing.mts`,
    )
    expect(errors).toContain(`${inventoryPath}: implemented duplicates backend/missing.mts`)
  })

  it('rejects a classified exception without a rationale', () => {
    const errors = checkPostPublicationReaderInventory(
      makeContext({
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [{ path: 'backend/direct.mts', classification: 'direct-sql' }],
        classified_exceptions: [
          {
            path: 'backend/reader.mts',
            classification: 'raw-hydrator',
            reason: 'Bogus free-text exception.',
          },
        ],
      }),
    )
    expect(errors).toContain(
      `${inventoryPath}: classified_exceptions requires a reason and classified owner`,
    )
  })

  it('accepts a non-reader mutation exception without a reader owner', () => {
    const errors = checkPostPublicationReaderInventory(
      makeContext({
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [{ path: 'backend/direct.mts', classification: 'direct-sql' }],
        classified_exceptions: [
          {
            path: 'backend/reader.mts',
            classification: 'mutation',
            reason: 'Mutation work does not serialize public post rows.',
          },
        ],
      }),
    )
    expect(errors).toEqual([])
  })

  it('requires a classified owner for a newly added exception', () => {
    const errors = checkPostPublicationReaderInventory(
      makeContext({
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [{ path: 'backend/direct.mts', classification: 'direct-sql' }],
        classified_exceptions: [
          {
            path: 'backend/reader.mts',
            classification: 'raw-hydrator',
            reason: 'A new SQL reader cannot claim an unreviewed ownerless exception.',
          },
        ],
      }),
    )
    expect(errors).toContain(
      `${inventoryPath}: classified_exceptions requires a reason and classified owner`,
    )
  })

  it('rejects a classified exception whose owner classification does not match inventory', () => {
    const errors = checkPostPublicationReaderInventory(
      makeContext({
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [{ path: 'backend/direct.mts', classification: 'direct-sql' }],
        classified_exceptions: [
          {
            path: 'backend/reader.mts',
            classification: 'raw-hydrator',
            reason: 'Bogus mismatched owner.',
            owner_path: 'backend/direct.mts',
            owner_classification: 'public-sql',
          },
        ],
      }),
    )
    expect(errors).toContain(
      `${inventoryPath}: classified_exceptions owner classification must match backend/direct.mts`,
    )
  })

  it('fails safely when the inventory shape is malformed', () => {
    const errors = checkPostPublicationReaderInventory(makeContext({}))
    expect(errors).toEqual([
      `${inventoryPath}: expected an inventory object with all reader arrays`,
    ])
  })

  it('fails safely when an inventory row is malformed', () => {
    const errors = checkPostPublicationReaderInventory(
      makeContext({
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [null],
        classified_exceptions: [],
      }),
    )
    expect(errors).toContain(`${inventoryPath}: implemented contains an invalid row`)
  })

  it('requires the inventory whenever the canonical builder is tracked', () => {
    const context = makeContext({})
    const trackedFileSet = new Set(context.trackedFileSet)
    trackedFileSet.delete(inventoryPath)
    trackedFileSet.add(canonicalBuilder)
    const errors = checkPostPublicationReaderInventory({ ...context, trackedFileSet })
    expect(errors).toEqual([`${inventoryPath}: missing required post-publication reader inventory`])
  })
})
