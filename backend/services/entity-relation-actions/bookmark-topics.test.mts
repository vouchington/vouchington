import { describe, expect, it } from 'vitest'
import {
  createTestTopic,
  createTestUser,
  withCapturedTestQueries,
  countCapturedQueriesByAnnotation,
} from '@voucha/test-helpers'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { getTopicByAnyWithRedirectCached } from '@services/entity-fetch'
import { prepareBookmarkActions } from './bookmark.mts'

describe('topic bookmark authorization', () => {
  it('loads several cold topics once and shares the warm cache with single reads', async () => {
    const user = await createTestUser({ administrator: true })
    const topics = await Promise.all([
      createTestTopic({ user }),
      createTestTopic({ user }),
      createTestTopic({ user }),
    ])
    const inputs = topics.map(({ id }) => ({
      entityType: 'topic',
      entityId: id,
      predicate: 'follow',
    }))
    const prepare = () => prepareBookmarkActions(user, { kind: 'first_party' }, inputs)
    const expected = topics.map(({ id }) => ({ status: 'fulfilled', value: { targetId: id } }))
    const cold = await settleCacheFills(() => withCapturedTestQueries(prepare))
    expect(cold.result).toMatchObject(expected)
    expect(cold.queries).toHaveLength(1)
    expect(countCapturedQueriesByAnnotation(cold.queries, 'getTopicsByAnyWithRedirectBatch')).toBe(
      1,
    )

    const warm = await withCapturedTestQueries(prepare)
    expect(warm.result).toMatchObject(expected)
    expect(warm.queries).toHaveLength(0)

    const single = await withCapturedTestQueries(() =>
      getTopicByAnyWithRedirectCached(topics[0].id),
    )
    expect(single.result?.topic.id).toBe(topics[0].id)
    expect(single.queries).toHaveLength(0)
  })

  it('resolves a merged topic to the destination before bookmarking', async () => {
    const user = await createTestUser({ administrator: true })
    const source = await createTestTopic({ user })
    const destination = await createTestTopic({ user })
    await mergeTopicIdsForTest(user, source.id, destination.id)
    const result = await prepareBookmarkActions(user, { kind: 'first_party' }, [
      { entityType: 'topic', entityId: source.id, predicate: 'follow' },
    ])
    expect(result).toMatchObject([{ status: 'fulfilled', value: { targetId: destination.id } }])
  })
})
