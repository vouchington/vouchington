import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  blockUrlHostname,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followRssFeed,
  insertTestRssFeedItem,
  insertTestStory,
  insertTestUrl,
  insertTestUrlHostname,
  muteUrlHostname,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { getFeedStoryExpansions } from './story-expansions.mts'

async function addItem(feedId: string, hostname: string, isBlocked = false) {
  const hostnameId = await insertTestUrlHostname({ hostname, is_blocked: isBlocked })
  const guid = randomUUID()
  const urlId = await insertTestUrl({ url: `https://${hostname}/${guid}`, hostnameId })
  const itemId = await insertTestRssFeedItem({
    rssFeedId: feedId,
    urlId,
    guid,
    itemData: { title: hostname },
    contentSha256: createHash('sha256').update(guid).digest(),
  })
  return { hostnameId, itemId }
}

describe('getFeedStoryExpansions hostname exclusions', () => {
  it('drops the official item and members on blocked, muted or globally blocked hostnames', async () => {
    const viewer = await createTestUser()
    const feedId = await createTestRssFeedWithTiming((await createTestTopic()).id)
    await followRssFeed(viewer, feedId)
    const suffix = randomUUID()
    const blockedParent = await insertTestUrlHostname({ hostname: `blocked-${suffix}.example.com` })

    const official = await addItem(feedId, `sub.blocked-${suffix}.example.com`)
    const matched = await addItem(feedId, `matched-${suffix}.example.com`)
    const visible = await addItem(feedId, `visible_a-${suffix}.example.com`)
    const lookalike = await addItem(feedId, `sub.visibleqa-${suffix}.example.com`)
    const muted = await addItem(feedId, `muted-${suffix}.example.com`)
    const global = await addItem(feedId, `global-${suffix}.example.com`, true)
    const underscoreParent = await insertTestUrlHostname({
      hostname: `visible_a-x-${suffix}.example.com`,
    })
    const story = await insertTestStory({ officialRssFeedItemId: official.itemId })
    await Promise.all(
      [official, matched, visible, lookalike, muted, global].map(item =>
        setTestItemStoryId(item.itemId, story.id),
      ),
    )
    const request = [
      { story_id: story.id, entity_id: matched.itemId, delivery_type: 'direct' as const },
    ]
    const expandedIds = async () =>
      (await getFeedStoryExpansions(viewer, request, { feed_type: 'follow_rss_feeds' }))[story.id]!
        .item_ids

    expect((await expandedIds()).toSorted()).toEqual(
      [official, matched, visible, lookalike, muted].map(item => item.itemId).toSorted(),
    )

    await blockUrlHostname(viewer, blockedParent)
    await muteUrlHostname(viewer, muted.hostnameId)
    await muteUrlHostname(viewer, underscoreParent)

    expect((await expandedIds()).toSorted()).toEqual(
      [matched, visible, lookalike].map(item => item.itemId).toSorted(),
    )
  })
})
