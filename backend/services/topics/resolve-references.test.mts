import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createSlugFromTitle, isSlug } from '@modules/utils'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { insertTopicAliasForTest } from '@voucha/test-helpers/sql-topics'
import { getTopicsByReferenceBatch } from './resolve-references.mts'

describe('getTopicsByReferenceBatch', () => {
  it('resolves duplicates, different keys for one topic, uppercase UUIDs, misses, and whitespace while keeping input order', async () => {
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
      `BATCH ALPHA ${suffix}`,
      `BATCH BETA ${suffix}`,
      `batch-beta-${suffix}`,
      `batch-alias-${suffix}`,
      `batch-gamma-${suffix}`,
      `batch-alpha-${suffix}`,
      `batch-missing-${suffix}`,
      '',
    ])

    expect(results.map(topic => topic?.id ?? null)).toEqual([
      null,
      slugTopic,
      slugTopic,
      slugTopic,
      nameTopic,
      null,
      aliasTopic,
      aliasTopic,
      slugTopic,
      null,
      null,
    ])
  })

  it('enforces exact precedence across slug, derived slug, name, alias, and merged source', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)

    // Active slug beats an alias on another topic with the same string.
    const slugOverAliasWinner = await insertTestTopic({
      createdById: user.id,
      name: `Slug Over Alias ${suffix}`,
      slug: `precedence-slug-alias-${suffix}`,
    })
    const slugOverAliasLoser = await insertTestTopic({
      createdById: user.id,
      name: `Alias Collision Loser ${suffix}`,
      slug: `precedence-slug-alias-loser-${suffix}`,
    })
    await insertTopicAliasForTest(slugOverAliasLoser, `precedence-slug-alias-${suffix}`)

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

    // Merged-source slug redirects when uncontested, loses to an active name, and loses to an alias.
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

    const mergedAliasLoser = await insertTestTopic({
      createdById: user.id,
      name: `Merged Alias Loser ${suffix}`,
      slug: `precedence-malias-${suffix}`,
    })
    await mergeTopicForTest(mergedAliasLoser, mergedDestination, user.id)
    const aliasOverMergedSlug = await insertTestTopic({
      createdById: user.id,
      name: `Alias Over Merged ${suffix}`,
      slug: `precedence-alias-over-merged-${suffix}`,
    })
    await insertTopicAliasForTest(aliasOverMergedSlug, `precedence-malias-${suffix}`)

    // Active derived slug (priority 2) beats a merged exact slug (priority 5).
    const longMergedExactSlug = `precedence-derived-active-padding-${suffix}-merged-suffix-extra`
    const activeDerivedSlug = createSlugFromTitle(longMergedExactSlug)
    expect(isSlug(longMergedExactSlug)).toBe(true)
    expect(activeDerivedSlug).not.toBe(longMergedExactSlug)
    const mergedLongExact = await insertTestTopic({
      createdById: user.id,
      name: `Merged Long Exact ${suffix}`,
      slug: longMergedExactSlug,
    })
    await mergeTopicForTest(mergedLongExact, mergedDestination, user.id)
    const activeDerivedOverMergedExact = await insertTestTopic({
      createdById: user.id,
      name: `Active Derived Winner ${suffix}`,
      slug: activeDerivedSlug,
    })

    const [
      bySlugOverAlias,
      byDerived,
      byName,
      byMergedId,
      byMergedSlug,
      byMergedName,
      byNameOverMergedSlug,
      byAliasOverMergedSlug,
      byActiveDerivedOverMergedExact,
    ] = await getTopicsByReferenceBatch([
      `precedence-slug-alias-${suffix}`,
      `Precedence Derived ${suffix}`,
      `PRECEDENCE NAME ${suffix}`,
      mergedSource.toUpperCase(),
      `precedence-merged-${suffix}`,
      `MERGED NAME ${suffix}`,
      `precedence-mslug-${suffix}`,
      `precedence-malias-${suffix}`,
      longMergedExactSlug,
    ])

    expect(bySlugOverAlias?.id).toBe(slugOverAliasWinner)
    expect(byDerived?.id).toBe(derivedTopic)
    expect(byName?.id).toBe(nameWinner)
    expect(byMergedId?.id).toBe(mergedDestination)
    expect(byMergedSlug?.id).toBe(mergedDestination)
    expect(byMergedName?.id).toBe(mergedDestination)
    expect(byNameOverMergedSlug?.id).toBe(nameOverMergedSlug)
    expect(byAliasOverMergedSlug?.id).toBe(aliasOverMergedSlug)
    expect(byActiveDerivedOverMergedExact?.id).toBe(activeDerivedOverMergedExact)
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
