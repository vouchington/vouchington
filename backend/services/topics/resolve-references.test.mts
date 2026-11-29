import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { insertTopicAliasForTest } from '@voucha/test-helpers/sql-topics'
import { getTopicsByReferenceBatch } from './resolve-references.mts'

describe('getTopicsByReferenceBatch', () => {
  it('resolves duplicates, uppercase UUIDs, misses, and whitespace while keeping input order', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const slugTopic = await insertTestTopic({
      createdById: user.id,
      name: `Batch Alpha ${suffix}`,
      slug: `batch-alpha-${suffix}`,
    })
    const nameTopic = await insertTestTopic({
      createdById: user.id,
      name: `Batch Beta ${suffix}`,
      slug: `batch-beta-alt-${suffix}`,
    })
    const aliasTopic = await insertTestTopic({
      createdById: user.id,
      name: `Batch Gamma ${suffix}`,
      slug: `batch-gamma-${suffix}`,
    })
    await insertTopicAliasForTest(aliasTopic, `batch-alias-${suffix}`)

    const results = await getTopicsByReferenceBatch([
      '   ',
      slugTopic.toUpperCase(),
      `batch-alpha-${suffix}`,
      `BATCH BETA ${suffix}`,
      `batch-beta-${suffix}`,
      `batch-alias-${suffix}`,
      `batch-alpha-${suffix}`,
      `batch-missing-${suffix}`,
      '',
    ])

    expect(results.map(topic => topic?.id ?? null)).toEqual([
      null,
      slugTopic,
      slugTopic,
      nameTopic,
      null,
      aliasTopic,
      slugTopic,
      null,
      null,
    ])
    expect(results[1]).not.toBe(results[2])
  })

  it('enforces exact precedence across slug, derived slug, name, alias, and merged source', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)

    // Derived slug beats case-insensitive exact name.
    const derivedTopic = await insertTestTopic({
      createdById: user.id,
      name: `Derived Owner ${suffix}`,
      slug: `precedence-derived-${suffix}`,
    })
    await insertTestTopic({
      createdById: user.id,
      name: `Precedence Derived ${suffix}`,
      slug: `precedence-name-loser-${suffix}`,
    })

    // Case-insensitive exact name beats alias on derived slug.
    const nameWinner = await insertTestTopic({
      createdById: user.id,
      name: `Precedence Name ${suffix}`,
      slug: `precedence-name-winner-${suffix}`,
    })
    const aliasLoser = await insertTestTopic({
      createdById: user.id,
      name: `Precedence Alias Loser ${suffix}`,
      slug: `precedence-alias-loser-${suffix}`,
    })
    await insertTopicAliasForTest(aliasLoser, `precedence-name-${suffix}`)

    // Active exact case-insensitive name beats a merged-source slug.
    const mergedSource = await insertTestTopic({
      createdById: user.id,
      name: `Merged Name ${suffix}`,
      slug: `precedence-merged-${suffix}`,
    })
    const mergedDestination = await insertTestTopic({
      createdById: user.id,
      name: `Merged Dest ${suffix}`,
      slug: `precedence-merged-dest-${suffix}`,
    })
    await mergeTopicForTest(mergedSource, mergedDestination, user.id)

    const mergedSlugLoser = await insertTestTopic({
      createdById: user.id,
      name: `Merged Slug Loser ${suffix}`,
      slug: `precedence-mslug-${suffix}`,
    })
    await mergeTopicForTest(mergedSlugLoser, mergedDestination, user.id)
    const nameOverMergedSlug = await insertTestTopic({
      createdById: user.id,
      name: `precedence-mslug-${suffix}`,
      slug: `precedence-name-over-mslug-${suffix}`,
    })

    const [byDerived, byName, byMergedId, byMergedSlug, byMergedName, byNameOverMergedSlug] =
      await getTopicsByReferenceBatch([
        `Precedence Derived ${suffix}`,
        `PRECEDENCE NAME ${suffix}`,
        mergedSource.toUpperCase(),
        `precedence-merged-${suffix}`,
        `MERGED NAME ${suffix}`,
        `precedence-mslug-${suffix}`,
      ])

    expect(byDerived?.id).toBe(derivedTopic)
    expect(byName?.id).toBe(nameWinner)
    expect(byMergedId?.id).toBe(mergedDestination)
    expect(byMergedSlug?.id).toBe(mergedDestination)
    expect(byMergedName?.id).toBe(mergedDestination)
    expect(byNameOverMergedSlug?.id).toBe(nameOverMergedSlug)
  })

  it('returns null when a topic or its merge destination is soft-deleted', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)

    const deletedTopic = await insertTestTopic({
      createdById: user.id,
      name: `Deleted Ref ${suffix}`,
      slug: `deleted-ref-${suffix}`,
    })
    await softDeleteTopic(deletedTopic, user.id)

    const source = await insertTestTopic({
      createdById: user.id,
      name: `Merged To Deleted Source ${suffix}`,
      slug: `merged-to-deleted-src-${suffix}`,
    })
    const destination = await insertTestTopic({
      createdById: user.id,
      name: `Merged To Deleted Dest ${suffix}`,
      slug: `merged-to-deleted-dst-${suffix}`,
    })
    await mergeTopicForTest(source, destination, user.id)
    await softDeleteTopic(destination, user.id)

    const results = await getTopicsByReferenceBatch([
      deletedTopic,
      `deleted-ref-${suffix}`,
      `Deleted Ref ${suffix}`,
      source,
      `merged-to-deleted-src-${suffix}`,
      `Merged To Deleted Source ${suffix}`,
    ])

    expect(results).toEqual([null, null, null, null, null, null])
  })

  it('skips querying Postgres when every reference is empty or whitespace', async () => {
    const queries = await captureScopedTestQueries(async () => {
      const results = await getTopicsByReferenceBatch(['', '   ', '\t\n'])
      expect(results).toEqual([null, null, null])
    })

    expect(queries.filter(query => query.text.includes('getTopicsByReferenceBatch'))).toHaveLength(
      0,
    )
  })
})
