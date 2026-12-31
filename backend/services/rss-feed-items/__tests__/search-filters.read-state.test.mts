import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertEntityRelation,
  createTestUrlWithHostname,
  insertTestRssFeed,
  insertTestRssFeedItem,
  insertTestStory,
  insertTestTopic,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { searchRssFeedItems } from '../search.mts'
import { setTestRssFeedDiscoverable } from '@voucha/test-helpers/entities/rss-feeds-discovery'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { entityRelationsWorkConfig } from '@services/entity-relations/work-limits'

const readStateFilterLabels = {
  read: {
    namePrefix: 'Read Filter',
    slugPrefix: 'read-filter',
    readContentKey: 'read',
    unreadContentKey: 'unread',
    peerTitlePrefix: 'Read Peer',
    peerContentKey: 'read-peer',
    markPeersRead: true,
  },
  unread: {
    namePrefix: 'Unread Filter',
    slugPrefix: 'unread-filter',
    readContentKey: 'unread-read',
    unreadContentKey: 'unread-unread',
    peerTitlePrefix: 'Unread Peer',
    peerContentKey: 'unread-peer',
    markPeersRead: false,
  },
} as const

async function insertReadStateFilterFixture(filterCase: keyof typeof readStateFilterLabels) {
  const labels = readStateFilterLabels[filterCase]
  const user = await createTestUser()
  const random = Math.random().toString(36).slice(2, 8)

  const topicId = await insertTestTopic({
    name: `${labels.namePrefix} Topic ${random}`,
    slug: `${labels.slugPrefix}-topic-${random}`,
    createdById: user.id,
  })
  const feedId = await insertTestRssFeed({ topicId, title: `${labels.namePrefix} Feed ${random}` })

  const urlId1 = await createTestUrlWithHostname()
  const urlId2 = await createTestUrlWithHostname()
  const ownedCreatedAt = new Date(Date.now() - 60_000)

  const readItemId = await insertTestRssFeedItem({
    createdAt: new Date(ownedCreatedAt.getTime() + 1000),
    rssFeedId: feedId,
    urlId: urlId1,
    guid: `${labels.slugPrefix}-read-${random}`,
    itemData: { title: `Read Item ${random}` },
    contentSha256: createHash('sha256').update(`${labels.readContentKey}-${random}`).digest(),
  })
  const unreadItemId = await insertTestRssFeedItem({
    createdAt: ownedCreatedAt,
    rssFeedId: feedId,
    urlId: urlId2,
    guid: `${labels.slugPrefix}-unread-${random}`,
    itemData: { title: `Unread Item ${random}` },
    contentSha256: createHash('sha256').update(`${labels.unreadContentKey}-${random}`).digest(),
  })

  await insertEntityRelation('relation__user__read__rss_feed_item', user.id, readItemId)

  const peerTopicId = await insertTestTopic({
    name: `${labels.namePrefix} Peer Topic ${random}`,
    slug: `${labels.slugPrefix}-peer-topic-${random}`,
    createdById: user.id,
  })
  const peerFeedId = await insertTestRssFeed({
    topicId: peerTopicId,
    title: `${labels.namePrefix} Peer Feed ${random}`,
  })
  const peerUrlId = await createTestUrlWithHostname()
  const peerIds = await Promise.all(
    Array.from({ length: 11 }, (_, index) =>
      insertTestRssFeedItem({
        rssFeedId: peerFeedId,
        urlId: peerUrlId,
        guid: `${labels.slugPrefix}-peer-${random}-${index}`,
        itemData: { title: `${labels.peerTitlePrefix} ${random} ${index}` },
        contentSha256: createHash('sha256')
          .update(`${labels.peerContentKey}-${random}-${index}`)
          .digest(),
      }),
    ),
  )
  if (labels.markPeersRead) {
    await Promise.all(
      peerIds.map(peerId =>
        insertEntityRelation('relation__user__read__rss_feed_item', user.id, peerId),
      ),
    )
  }

  return { userId: user.id, feedId, readItemId, unreadItemId }
}

describe('searchRssFeedItems read filter', () => {
  it('returns only read items when read: true', async () => {
    const { userId, feedId, readItemId, unreadItemId } = await insertReadStateFilterFixture('read')

    const unscoped = await searchRssFeedItems({ read: true, currentUserId: userId })
    expect(unscoped.results.map(result => result.id)).not.toContain(readItemId)

    const { results } = await searchRssFeedItems({
      rss_feed_ids: [feedId],
      read: true,
      currentUserId: userId,
    })
    const ids = results.map(r => r.id)

    expect(ids).toEqual([readItemId])
    expect(ids).not.toContain(unreadItemId)
  })

  it('returns only unread items when read: false', async () => {
    const { userId, feedId, readItemId, unreadItemId } =
      await insertReadStateFilterFixture('unread')

    const unscoped = await searchRssFeedItems({ read: false, currentUserId: userId })
    expect(unscoped.results.map(result => result.id)).not.toContain(unreadItemId)

    const { results } = await searchRssFeedItems({
      rss_feed_ids: [feedId],
      read: false,
      currentUserId: userId,
    })
    const ids = results.map(r => r.id)

    expect(ids).toEqual([unreadItemId])
    expect(ids).not.toContain(readItemId)
  })

  it('continues past an empty window of read items', async () => {
    const { userId, feedId, unreadItemId } = await insertReadStateFilterFixture('unread')
    const restore = overrideDynamicConfigFieldsForTest(entityRelationsWorkConfig, {
      unread_candidate_limit: 1,
    })
    try {
      const options = { rss_feed_ids: [feedId], read: false, currentUserId: userId }
      const first = await searchRssFeedItems(options)
      expect(first.results).toEqual([])
      expect(first.page_info).toMatchObject({ has_next_page: true, end_cursor: expect.any(String) })
      const next = await searchRssFeedItems({ ...options, after: first.page_info.end_cursor! })
      expect(next.results.map(item => item.id)).toEqual([unreadItemId])
      expect(next.page_info.has_next_page).toBe(false)
    } finally {
      restore()
    }
  })

  it('continues past a hidden official source to its visible unread story sibling', async () => {
    const { userId, feedId, unreadItemId } = await insertReadStateFilterFixture('unread')
    const topicId = await insertTestTopic({
      name: `Private source ${unreadItemId}`,
      slug: `hidden-unread-${unreadItemId}`,
      createdById: userId,
    })
    const hiddenFeed = await insertTestRssFeed({ topicId, title: 'Private source' })
    const hidden = await insertTestRssFeedItem({
      createdAt: new Date(),
      rssFeedId: hiddenFeed,
      urlId: await createTestUrlWithHostname(),
      guid: `hidden-${unreadItemId}`,
      itemData: { title: 'Ineligible official story' },
      contentSha256: createHash('sha256').update(unreadItemId).digest(),
    })
    const story = await insertTestStory({ officialRssFeedItemId: hidden })
    await setTestItemStoryId(hidden, story.id)
    await setTestItemStoryId(unreadItemId, story.id)
    await setTestRssFeedDiscoverable(hiddenFeed, false)
    const restore = overrideDynamicConfigFieldsForTest(entityRelationsWorkConfig, {
      unread_candidate_limit: 1,
    })
    try {
      const options = { story_id: story.id, read: false, currentUserId: userId }
      const first = await searchRssFeedItems(options)
      expect(first.results).toEqual([])
      expect(first.page_info.has_next_page).toBe(true)
      const next = await searchRssFeedItems({ ...options, after: first.page_info.end_cursor! })
      expect(next.results.map(row => row.id)).toEqual([unreadItemId])
      expect(next.page_info.has_next_page).toBe(false)
      const scoped = await searchRssFeedItems({ ...options, rss_feed_ids: [feedId] })
      expect(scoped.results.map(row => row.id)).toEqual([unreadItemId])
    } finally {
      restore()
    }
  })

  it('selects an eligible story sibling when the official item is filtered out', async () => {
    const user = await createTestUser()
    const random = Math.random().toString(36).slice(2, 8)
    const topicId = await insertTestTopic({
      name: `Story Read Filter Topic ${random}`,
      slug: `story-read-filter-topic-${random}`,
      createdById: user.id,
    })
    const feedId = await insertTestRssFeed({ topicId, title: `Story Read Filter Feed ${random}` })
    const [officialUrlId, siblingUrlId] = await Promise.all([
      createTestUrlWithHostname(),
      createTestUrlWithHostname(),
    ])
    const [officialItemId, siblingItemId] = await Promise.all([
      insertTestRssFeedItem({
        rssFeedId: feedId,
        urlId: officialUrlId,
        guid: `official-filtered-${random}`,
        itemData: { title: `Official ${random}` },
        contentSha256: createHash('sha256').update(`official-${random}`).digest(),
      }),
      insertTestRssFeedItem({
        rssFeedId: feedId,
        urlId: siblingUrlId,
        guid: `sibling-eligible-${random}`,
        itemData: { title: `Sibling ${random}` },
        contentSha256: createHash('sha256').update(`sibling-${random}`).digest(),
      }),
    ])
    const story = await insertTestStory({ officialRssFeedItemId: officialItemId })
    await Promise.all([
      setTestItemStoryId(officialItemId, story.id),
      setTestItemStoryId(siblingItemId, story.id),
      insertEntityRelation('relation__user__read__rss_feed_item', user.id, siblingItemId),
    ])

    const { results } = await searchRssFeedItems({
      rss_feed_ids: [feedId],
      read: true,
      currentUserId: user.id,
    })
    expect(results.map(result => result.id)).toContain(siblingItemId)
    expect(results.map(result => result.id)).not.toContain(officialItemId)
  })
})
