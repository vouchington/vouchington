import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  createTestTopic,
  createTestUser,
  createTestUserDirect,
  insertTestPost,
} from '@voucha/test-helpers'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { invalidate } from '../entity-cache/invalidate.mts'
import { getTopicByAny } from '@services/topics/get'
import { updateTopic } from '@services/topics/update'
import * as anonymousCacheGeneration from '../entity-cache/anonymous-cache-generation.mts'
import {
  countCapturedQueriesByAnnotation,
  withCapturedTestQueries,
} from '@voucha/test-helpers/query-capture'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { searchOmnisearch } from './omnisearch.mts'

describe('anonymous omnisearch cache', () => {
  it('reuses the cached post result and body without a public eligibility recheck', async () => {
    const suffix = randomUUID().replaceAll('-', '')
    const term = `omnicache${suffix}`
    const title = `${term} post title`
    const user = await createTestUserDirect()
    const postId = await insertTestPost({
      title,
      slug: `omni-cache-${suffix}`,
      createdById: user.id,
      markdown: `Unique omnisearch body ${suffix}`,
    })
    const options = { textSearchQuery: term, limit: 3 }
    const generationBefore = await anonymousCacheGeneration.getAnonymousCacheGeneration()
    const first = await settleCacheFills(() =>
      withCapturedTestQueries(() => searchOmnisearch(options)),
    )
    const second = await withCapturedTestQueries(() => searchOmnisearch(options))
    const generationAfter = await anonymousCacheGeneration.getAnonymousCacheGeneration()

    for (const read of [first, second]) {
      expect(read.result.posts).toContainEqual(expect.objectContaining({ id: postId, title }))
      expect(
        read.queries.filter(query =>
          /\/\* (?:getPublicPostIds|canViewPostsBatch) \*\//.test(query.text),
        ),
      ).toEqual([])
    }
    expect(
      countCapturedQueriesByAnnotation(first.queries, 'getAnonymousPostRowsByAnyBatch'),
    ).toBeGreaterThan(0)
    const stableGeneration = generationBefore === generationAfter
    const snapshotQueries = countCapturedQueriesByAnnotation(
      second.queries,
      'getAnonymousPostRowsByAnyBatch',
    )
    const searchQueries = countCapturedQueriesByAnnotation(second.queries, 'buildPostSearchQuery')
    expect(stableGeneration ? snapshotQueries : 0).toBe(0)
    expect(stableGeneration ? searchQueries : 0).toBe(0)
  })

  it('keeps the cached topic order but reads names from the topic cache', async () => {
    // Other test files advance the shared generation, which would make the second search miss.
    const pin = vi
      .spyOn(anonymousCacheGeneration, 'getAnonymousCacheGeneration')
      .mockResolvedValue(randomUUID())
    onTestFinished(() => pin.mockRestore())
    const term = `omnitopic${randomUUID().replaceAll('-', '')}`
    const admin = await createTestUser({ administrator: true })
    for (const suffix of ['one', 'two', 'three', 'four']) {
      await createTestTopic({ user: admin, name: `${term} ${suffix}` })
    }
    const options = { textSearchQuery: term, limit: 4 }
    const [first, second, third, fourth] = (await searchOmnisearch(options)).topics
    const renamedName = `${term} renamed`
    await updateTopic(admin, (await getTopicByAny(first!.id))!, { name: renamedName })
    await softDeleteTopic(second!.id, admin.id)
    await invalidate.topics(second!.id, second!.slug, second!.name)
    const mergeTarget = await createTestTopic({ user: admin })
    await mergeTopicForTest(third!.id, mergeTarget.id, admin.id)
    await invalidate.topics(third!.id, third!.slug, third!.name)

    const reread = await withCapturedTestQueries(() => searchOmnisearch(options))
    expect(countCapturedQueriesByAnnotation(reread.queries, 'buildTopicSearchQuery')).toBe(0)
    expect(reread.result.topics).toEqual([{ ...first, name: renamedName }, fourth])
  })
})
