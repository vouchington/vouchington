import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertEntityRelation,
  insertTestRssFeed,
  insertTestTopic,
} from '@voucha/test-helpers'
import { mergeTopicForTest } from '@voucha/test-helpers/entities/topics/deletion'
import { readUserRssFeedsForExport } from './export-rss-feeds.mts'
import { readUserTopicsForExport } from './export-topics.mts'

describe('follow exports and merged topics', () => {
  it('leaves out a followed topic and a followed feed whose topic is merged', async () => {
    const user = await createTestUser()
    const suffix = Math.random().toString(36).slice(2)
    const followTopicWithFeed = async (label: string) => {
      const slug = `export-${label}-${suffix}`
      const topicId = await insertTestTopic({ name: slug, slug, createdById: user.id })
      const feedId = await insertTestRssFeed({
        topicId,
        title: slug,
        rssFeedUrl: `https://${slug}.example.com/feed.xml`,
      })
      await insertEntityRelation('relation__user__follow__topic', user.id, topicId)
      await insertEntityRelation('relation__user__follow__rss_feed', user.id, feedId)
      return { slug, topicId }
    }
    const kept = await followTopicWithFeed('kept')
    const merged = await followTopicWithFeed('merged')
    // Marks the source directly, leaving its references behind. A real merge moves them first.
    await mergeTopicForTest(merged.topicId, kept.topicId, user.id)

    const topics = await readUserTopicsForExport(user.id, 10)
    const feeds = await readUserRssFeedsForExport(user.id, 10)

    expect(topics.map(topic => topic.slug)).toEqual([kept.slug])
    expect(feeds.map(feed => feed.title)).toEqual([kept.slug])
  })
})
