import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestTopic,
  createTestUserDirect,
  insertScoredPostTopicCategoryRelation,
  insertTestPost,
  insertTestRssFeed,
  insertTestRssFeedItem,
} from '@voucha/test-helpers'
import { setTestRssFeedDiscoverable } from '@voucha/test-helpers/entities/rss-feeds-discovery'
import { addRssFeedItemSource } from '@voucha/test-helpers/entities/rss-feed-items'
import { insertTestUrlDirect } from '@voucha/test-helpers/entities/urls'
import { addCategoryToRssFeedItem } from '@voucha/test-helpers/entities/rss-feed-item-category-fixtures'
import { listNewsFeedTargets, listPostFeedTargets } from '../publication-targets.mts'

const DAY_MS = 24 * 60 * 60_000

async function insertPost(overrides: Partial<Parameters<typeof insertTestPost>[0]> = {}) {
  const suffix = randomUUID()
  const [user, topic] = await Promise.all([createTestUserDirect(), createTestTopic()])
  const id = await insertTestPost({
    title: `Post ${suffix}`,
    slug: `post-${suffix}`,
    markdown: 'Text',
    createdById: user.id,
    clearanceStatus: 'approved',
    ...overrides,
  })
  await insertScoredPostTopicCategoryRelation(id, topic.id, user.id)
  return { id, userId: user.id, topicId: topic.id }
}

describe('listPostFeedTargets', () => {
  it('lists the unfiltered feed and the feeds of the author and the topic', async () => {
    const post = await insertPost()
    const targets = await listPostFeedTargets([post.id, post.id])
    expect(targets).toHaveLength(3)
    expect(targets).toEqual(
      expect.arrayContaining([
        { scope: 'posts' },
        { scope: 'posts_user', id: post.userId, postType: 'discussion' },
        { scope: 'posts_topic', id: post.topicId, postType: 'discussion' },
      ]),
    )
  })

  it('never names the author of an anonymous post', async () => {
    const post = await insertPost({ isAnonymous: true })
    const targets = await listPostFeedTargets([post.id])
    expect(targets).toContainEqual({
      scope: 'posts_topic',
      id: post.topicId,
      postType: 'discussion',
    })
    expect(JSON.stringify(targets)).not.toContain(post.userId)
  })

  it.each([
    ['is not approved', { clearanceStatus: 'pending' as const }],
    ['is private', { broadcast: 'followers' as const, privacy: 'private' as const }],
    ['is old', { createdAt: new Date(Date.now() - 8 * DAY_MS) }],
  ])('lists nothing for a post that %s', async (_case, overrides) => {
    const post = await insertPost(overrides)
    expect(await listPostFeedTargets([post.id])).toEqual([])
  })
})

describe('listNewsFeedTargets', () => {
  async function insertItem(publishedAt = new Date()) {
    const [source, category] = await Promise.all([createTestTopic(), createTestTopic()])
    const rssFeedId = await insertTestRssFeed({ topicId: source.id, title: 'Feed' })
    const guid = randomUUID()
    const url = await insertTestUrlDirect(null, `https://example.com/${guid}`)
    const id = await insertTestRssFeedItem({
      rssFeedId,
      urlId: url!.id,
      guid,
      itemData: { title: guid, link: `https://example.com/${guid}`, pubDate: publishedAt },
      contentSha256: createHash('sha256').update(guid).digest(),
      createdAt: publishedAt,
    })
    await addCategoryToRssFeedItem(id, category.id, guid)
    return { id, rssFeedId, sourceTopicId: source.id, categoryTopicId: category.id }
  }

  it('lists the unfiltered feed and the feeds of the source and the category', async () => {
    const item = await insertItem()
    const targets = await listNewsFeedTargets([item.id])
    expect(targets).toHaveLength(3)
    expect(targets).toEqual(
      expect.arrayContaining([
        { scope: 'news' },
        { scope: 'news_source_topic', id: item.sourceTopicId },
        { scope: 'news_category_topic', id: item.categoryTopicId },
      ]),
    )
  })

  it('leaves out a source that is not discoverable', async () => {
    const item = await insertItem()
    const hiddenTopic = await createTestTopic()
    const hiddenFeedId = await insertTestRssFeed({ topicId: hiddenTopic.id, title: 'Hidden' })
    await addRssFeedItemSource(hiddenFeedId, item.id)
    await setTestRssFeedDiscoverable(hiddenFeedId, false)
    const targets = await listNewsFeedTargets([item.id])
    expect(targets).toContainEqual({ scope: 'news_source_topic', id: item.sourceTopicId })
    expect(JSON.stringify(targets)).not.toContain(hiddenTopic.id)
  })

  it('lists nothing without a discoverable source, or for an old item', async () => {
    const [hidden, old] = await Promise.all([
      insertItem(),
      insertItem(new Date(Date.now() - 8 * DAY_MS)),
    ])
    await setTestRssFeedDiscoverable(hidden.rssFeedId, false)
    expect(await listNewsFeedTargets([hidden.id, old.id])).toEqual([])
  })
})
