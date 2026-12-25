import { describe, expect, it } from 'vitest'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import { withCapturedTestQueries } from '@voucha/test-helpers/query-capture'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { caches } from '@services/entity-cache/caches'
import { getTopicProvenanceFacts } from './entity-facts.mts'

describe('cached provenance', () => {
  it('hydrates only missing topics and bypasses the cache on explicit primary reads', async () => {
    const user = await createTestUser()
    const [first, second] = await Promise.all([
      createTestTopic({ user }),
      createTestTopic({ user }),
    ])
    await settleCacheFills(() => getTopicProvenanceFacts([first.id]))
    const ids = [first.id, second.id, second.id]
    const mixed = await settleCacheFills(() =>
      withCapturedTestQueries(() => getTopicProvenanceFacts(ids)),
    )
    expect(mixed.queries.map(query => query.values[0])).toEqual([[second.id]])
    const warm = await withCapturedTestQueries(() => getTopicProvenanceFacts(ids))
    expect(warm.queries).toHaveLength(0)
    const live = await withCapturedTestQueries(() =>
      getTopicProvenanceFacts(ids, { readOnly: false }),
    )
    expect(live.queries).toHaveLength(1)
    expect(warm.result).toEqual(live.result)
  })

  it('drops the source topic from warm provenance on merge', async () => {
    const user = await createTestUser({ administrator: true })
    const [source, destination] = await Promise.all([
      createTestTopic({ user }),
      createTestTopic({ user }),
    ])
    const ids = [source.id, destination.id]
    expect((await settleCacheFills(() => getTopicProvenanceFacts(ids))).size).toBe(2)
    expect(await caches.topic_provenance.get(source.id)).toBeTruthy()
    await mergeTopicIdsForTest(user, source.id, destination.id)
    expect([...(await getTopicProvenanceFacts(ids)).keys()]).toEqual([destination.id])
  })
})
