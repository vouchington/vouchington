import { describe, expect, it } from 'vitest'
import {
  createTestTopic,
  insertTestUrlHostname,
  setTestTopicHostnameLink,
} from '@voucha/test-helpers'
import { markTestTopicInactiveKeepingAliases } from '@voucha/test-helpers/publication-test-queries'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { resolveTopic, resolveTopics } from './resolve-topic.mts'

describe('topic fixture cache invalidation', () => {
  it('stops resolving an inactive topic by id, slug and name', async () => {
    const topic = await createTestTopic()
    const keys = [topic.id, topic.slug, topic.name]
    const before = await settleCacheFills(() => resolveTopics(keys))
    expect(before.map(row => row?.id)).toEqual([topic.id, topic.id, topic.id])

    await markTestTopicInactiveKeepingAliases(topic.id)
    expect(await resolveTopics(keys)).toEqual([null, null, null])
  })

  it('returns a newly linked hostname when the topic slug was already cached', async () => {
    const topic = await createTestTopic()
    const hostnameId = await insertTestUrlHostname({ hostname: `${topic.slug}.example.com` })
    expect(await settleCacheFills(() => resolveTopic(topic.slug))).toMatchObject({
      id: topic.id,
      hostname_id: null,
    })

    await setTestTopicHostnameLink(topic.id, hostnameId)
    expect(await resolveTopic(topic.slug)).toMatchObject({ id: topic.id, hostname_id: hostnameId })
  })
})
