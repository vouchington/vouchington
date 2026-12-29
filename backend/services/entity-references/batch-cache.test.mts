import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestCommunity } from '@voucha/test-helpers/entities/communities'
import { insertTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { createTestUserDirect, createTestUsername } from '@voucha/test-helpers/entities/users'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { resolveCommunities } from './resolve-community.mts'
import { canonicalEntityIds } from './index.mts'
import { resolvePosts } from './resolve-post.mts'
import { resolveRssFeeds } from './resolve-rss-feed.mts'
import { resolveTopics } from './resolve-topic.mts'

const TOPIC_LOOKUP = 'getTopicsByAnyBatch'

describe('entity reference resolvers', () => {
  it('resolves every reference of one entity type in one statement', async () => {
    const user = await createTestUser()
    const username = createTestUsername()
    await createTestUserDirect({ username })
    const suffix = crypto.randomUUID().slice(0, 8)
    const topic = await insertTestTopic({
      createdById: user.id,
      name: `Count ${suffix}`,
      slug: `count-${suffix}`,
    })
    const post = await insertTestPost({
      title: `Count ${suffix}`,
      slug: `count-post-${suffix}`,
      createdById: user.id,
      markdown: 'count',
    })
    const host = `count-${suffix}.example.com`
    // Linking a feed invalidates its topic and temporarily suppresses refills.
    // Keep the topic whose cold and warm reads we measure independent of that write.
    const feedTopic = await insertTestTopic({
      createdById: user.id,
      name: `Feed ${suffix}`,
      slug: `feed-${suffix}`,
    })
    const feed = await insertTestRssFeed({
      topicId: feedTopic,
      title: `Count ${suffix}`,
      rssFeedUrl: `https://${host}/feed.xml`,
    })
    const community = await insertTestCommunity({
      createdById: user.id,
      slug: `count-community-${suffix}`,
    })
    const resolveAll = async () => {
      await resolveTopics([topic, `count-${suffix}`])
      await resolvePosts([post, `count-post-${suffix}`])
      await resolveRssFeeds([feed, `https://${host}/feed.xml`])
      await resolveCommunities([community.id, community.slug])
      await canonicalEntityIds('user', [username])
    }
    const cold = await settleCacheFills(() => captureScopedTestQueries(resolveAll))
    for (const comment of [
      TOPIC_LOOKUP,
      'getPostsByAnyBatch',
      'getCanonicalRssFeedsByAnyBatch',
      'getCommunitiesByAnyBatch',
      'getPublicUsersByAnyBatch',
    ]) {
      expect(cold.filter(query => query.text.includes(comment))).toHaveLength(1)
    }
    // A repeat resolves from the entity caches, so it sends no query.
    const warm = await captureScopedTestQueries(resolveAll)
    expect(warm).toEqual([])
  })
})
