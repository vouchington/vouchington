import { describe, expect, it } from 'vitest'
import { publicViewError } from './post-publication-reader-inventory-public-view.mts'
import { checkPostPublicationReaderInventory } from './post-publication-reader-inventory.mts'
import {
  canonicalBuilder,
  inventoryPath,
  makeContext,
} from './post-publication-reader-inventory.test-support.mts'

describe('post-publication reader inventory', () => {
  it('accepts a correlated eligibility EXISTS clause appended to its reader query', async () => {
    const direct = `import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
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
    const errors = await checkPostPublicationReaderInventory(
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

  it('reports a tracked reader that cannot be read', async () => {
    const ctx = makeContext({
      version: 1,
      canonical_builder: canonicalBuilder,
      implemented: [{ path: 'backend/direct.mts', classification: 'public-view' }],
      classified_exceptions: [],
    })
    const errors = await checkPostPublicationReaderInventory({
      ...ctx,
      readTrackedFile: path =>
        path === 'backend/direct.mts' ? null : (ctx.readTrackedFile?.(path) ?? null),
    })
    expect(errors).toEqual([
      `${inventoryPath}: unable to read implemented reader backend/direct.mts`,
    ])
  })

  it('allows an unfiltered post only in the owner branch of the landing-page lookup', async () => {
    const path = 'backend/services/my/landing-pages/item-lookups.mts'
    const source = `import sql from 'sql-template-strings'
import { read } from '@data-stores/psql'
function lookup(publicOnly: boolean) {
const query = sql\`/* getReviewsByIds */ SELECT p.id FROM posts p WHERE p.created_by_id = $1\`
if (publicOnly) query.append(sql\` AND EXISTS (
  SELECT 1 FROM view_public_post_eligibility eligibility WHERE eligibility.post_id = p.id
)\`)
const fragment = sql\` UNION ALL SELECT id FROM posts\`
read(query)
}`
    expect(await publicViewError(path, source)).toBeUndefined()
    const error = 'must compose view_public_post_eligibility'
    expect(await publicViewError(path, source.replace('if (publicOnly)', 'if (!publicOnly)'))).toBe(
      error,
    )
    expect(await publicViewError(path, source.replaceAll('publicOnly', 'other'))).toBe(error)
    expect(await publicViewError('backend/other.mts', source)).toBe(error)
    const unsafe = source.replace('read(query)', 'query.append(fragment); read(query)')
    expect(await publicViewError(path, unsafe)).toBe(error)
  })

  it('rejects duplicate and untracked migration paths', async () => {
    const errors = await checkPostPublicationReaderInventory(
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

  it('rejects a classified exception without a rationale', async () => {
    const errors = await checkPostPublicationReaderInventory(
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

  it('accepts a non-reader mutation exception without a reader owner', async () => {
    const errors = await checkPostPublicationReaderInventory(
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

  it('requires a classified owner for a newly added exception', async () => {
    const errors = await checkPostPublicationReaderInventory(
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

  it('rejects a classified exception whose owner classification does not match inventory', async () => {
    const errors = await checkPostPublicationReaderInventory(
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

  it('fails safely when the inventory shape is malformed', async () => {
    const errors = await checkPostPublicationReaderInventory(makeContext({}))
    expect(errors).toEqual([
      `${inventoryPath}: expected an inventory object with all reader arrays`,
    ])
  })

  it('fails safely when an inventory row is malformed', async () => {
    const errors = await checkPostPublicationReaderInventory(
      makeContext({
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [null],
        classified_exceptions: [],
      }),
    )
    expect(errors).toContain(`${inventoryPath}: implemented contains an invalid row`)
  })

  it('requires the inventory whenever the canonical builder is tracked', async () => {
    const context = makeContext({})
    const trackedFileSet = new Set(context.trackedFileSet)
    trackedFileSet.delete(inventoryPath)
    trackedFileSet.add(canonicalBuilder)
    const errors = await checkPostPublicationReaderInventory({ ...context, trackedFileSet })
    expect(errors).toEqual([`${inventoryPath}: missing required post-publication reader inventory`])
  })
})
