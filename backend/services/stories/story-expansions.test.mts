import { describe, expect, it } from 'vitest'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followRssFeed,
  hideRssFeedItem,
  insertTestStory,
  muteRssFeed,
  setTestItemStoryId,
  setTestRssFeedItemVotes,
} from '@voucha/test-helpers'
import { addRssFeedItemSource } from '@voucha/test-helpers/entities/rss-feed-items'
import { setTestRssFeedDiscoverable } from '@voucha/test-helpers/entities/rss-feeds-discovery'
import { disableTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds-state'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { storyRelatedItemsConfig } from './story-related-items-config.mts'
import { getFeedStoryExpansions } from './story-expansions.mts'

async function createStory(options: {
  followed: number
  unfollowedTop?: number
  officialSource?: 'followed' | 'unfollowed'
}) {
  const user = await createTestUser()
  const topic = await createTestTopic()
  const followedFeed = await createTestRssFeedWithTiming(topic.id)
  const otherFeed = await createTestRssFeedWithTiming((await createTestTopic()).id)
  await followRssFeed(user, followedFeed)
  const official = await createTestRssFeedItemWithUrl(
    options.officialSource === 'followed' ? followedFeed : otherFeed,
  )
  const followed = []
  for (let index = 0; index < options.followed; index += 1) {
    followed.push(await createTestRssFeedItemWithUrl(followedFeed))
  }
  const unfollowedTop = []
  for (let index = 0; index < (options.unfollowedTop ?? 0); index += 1) {
    unfollowedTop.push(await createTestRssFeedItemWithUrl(otherFeed))
  }
  const story = await insertTestStory({ officialRssFeedItemId: official.id })
  await Promise.all(
    [official, ...followed, ...unfollowedTop].map(item => setTestItemStoryId(item.id, story.id)),
  )
  return { user, story, official, followed, unfollowedTop, followedFeed, otherFeed }
}

const feedOptions = { feed_type: 'follow_rss_feeds' } as const
const row = (story_id: string, entity_id: string) => ({
  story_id,
  entity_id,
  delivery_type: 'direct' as const,
})

describe('getFeedStoryExpansions', () => {
  it('lists the official item, the matched item, then followed members by votes then id', async () => {
    const { user, story, official, followed } = await createStory({ followed: 4 })
    const [matched, low, high, tied] = followed as [
      (typeof followed)[0],
      (typeof followed)[0],
      (typeof followed)[0],
      (typeof followed)[0],
    ]
    await Promise.all([
      setTestRssFeedItemVotes(low.id, 1),
      setTestRssFeedItemVotes(high.id, 5),
      setTestRssFeedItemVotes(tied.id, 1),
    ])
    const lowTie = [low.id, tied.id].toSorted().toReversed()

    const expansions = await getFeedStoryExpansions(user, [row(story.id, matched.id)], feedOptions)

    // K defaults to three; the official item is shown although its source is not followed.
    expect(expansions[story.id]!.item_ids).toEqual([official.id, matched.id, high.id, ...lowTie])
  })

  it('omits the official item when it is the matched item and keeps K at zero to two items', async () => {
    const { user, story, official, followed } = await createStory({
      followed: 2,
      officialSource: 'followed',
    })
    const restore = overrideDynamicConfigFieldsForTest(storyRelatedItemsConfig, {
      feed_expansion_limit: 0,
    })
    try {
      expect(
        (await getFeedStoryExpansions(user, [row(story.id, official.id)], feedOptions))[story.id]!
          .item_ids,
      ).toEqual([official.id])
      expect(
        (await getFeedStoryExpansions(user, [row(story.id, followed[0]!.id)], feedOptions))[
          story.id
        ]!.item_ids,
      ).toEqual([official.id, followed[0]!.id])
    } finally {
      restore()
    }
  })

  it('applies the limit and drops an official item or member the viewer mutes or hides', async () => {
    const { user, story, official, followed, otherFeed } = await createStory({ followed: 4 })
    const [matched, hidden, kept, extra] = followed as [
      (typeof followed)[0],
      (typeof followed)[0],
      (typeof followed)[0],
      (typeof followed)[0],
    ]
    await hideRssFeedItem(user, hidden)
    await muteRssFeed(user, otherFeed)
    const restore = overrideDynamicConfigFieldsForTest(storyRelatedItemsConfig, {
      feed_expansion_limit: 1,
    })
    try {
      const ids = (await getFeedStoryExpansions(user, [row(story.id, matched.id)], feedOptions))[
        story.id
      ]!.item_ids
      // The muted official source is omitted; the hidden member is skipped; one other remains.
      expect(ids).not.toContain(official.id)
      expect(ids).not.toContain(hidden.id)
      expect(ids[0]).toBe(matched.id)
      expect(ids).toHaveLength(2)
      expect([kept.id, extra.id]).toContain(ids[1])
    } finally {
      restore()
    }
  })

  it('reads followed members only from the page window, never the whole story', async () => {
    const { user, story, official, followed } = await createStory({ followed: 4 })
    const request = [row(story.id, followed[0]!.id)]
    const restore = overrideDynamicConfigFieldsForTest(storyRelatedItemsConfig, {
      feed_expansion_window_scan_limit: 1,
    })
    try {
      // A scan limit of one reads one feed row, so at most one member besides official and matched.
      const narrow = await getFeedStoryExpansions(user, request, feedOptions)
      expect(narrow[story.id]!.item_ids.length).toBeLessThanOrEqual(3)
    } finally {
      restore()
    }
    // The default window reaches all three other followed members, capped at K = 3.
    const wide = await getFeedStoryExpansions(user, request, feedOptions)
    expect(wide[story.id]!.item_ids).toHaveLength(5)
    expect(wide[story.id]!.item_ids[0]).toBe(official.id)
  })

  it('ignores followed members the viewer does not see in the feed walk', async () => {
    const { user, story, followed, unfollowedTop } = await createStory({
      followed: 2,
      unfollowedTop: 3,
    })
    await Promise.all(unfollowedTop.map(item => setTestRssFeedItemVotes(item.id, 9)))
    const ids = (await getFeedStoryExpansions(user, [row(story.id, followed[0]!.id)], feedOptions))[
      story.id
    ]!.item_ids
    // Unfollowed members rank first but are not in the viewer's walk, so only followed ones show.
    expect(ids.slice(1)).toEqual([followed[0]!.id, followed[1]!.id])
  })

  it('shows an official item from a non-discoverable source only when the viewer follows it', async () => {
    const { user, story, official, followed, otherFeed } = await createStory({ followed: 1 })
    await setTestRssFeedDiscoverable(otherFeed, false)
    const request = [row(story.id, followed[0]!.id)]
    expect((await getFeedStoryExpansions(user, request, feedOptions))[story.id]!.item_ids).toEqual([
      followed[0]!.id,
    ])
    await followRssFeed(user, otherFeed)
    expect((await getFeedStoryExpansions(user, request, feedOptions))[story.id]!.item_ids).toEqual([
      official.id,
      followed[0]!.id,
    ])
  })

  it('excludes the official item when its only source is disabled even if followed', async () => {
    const { user, story, followed, otherFeed } = await createStory({ followed: 1 })
    await followRssFeed(user, otherFeed)
    await disableTestRssFeed(otherFeed)
    const matched = followed[0]!.id
    const expansions = await getFeedStoryExpansions(user, [row(story.id, matched)], feedOptions)
    expect(expansions[story.id]!.item_ids).toEqual([matched])
  })

  it('requires one official source to be both unmuted and discoverable or followed', async () => {
    const { user, story, official, followed, otherFeed } = await createStory({ followed: 1 })
    // Source one is unmuted but neither discoverable nor followed; source two is discoverable but
    // muted. Neither source alone qualifies, so the official item stays hidden.
    await setTestRssFeedDiscoverable(otherFeed, false)
    const mutedFeed = await createTestRssFeedWithTiming((await createTestTopic()).id)
    await addRssFeedItemSource(mutedFeed, official.id)
    await muteRssFeed(user, mutedFeed)
    const request = [row(story.id, followed[0]!.id)]
    expect((await getFeedStoryExpansions(user, request, feedOptions))[story.id]!.item_ids).toEqual([
      followed[0]!.id,
    ])
  })

  it('returns nothing for share deliveries and items without a story', async () => {
    const { user, story, followed } = await createStory({ followed: 1 })
    expect(
      await getFeedStoryExpansions(
        user,
        [
          { story_id: story.id, entity_id: followed[0]!.id, delivery_type: 'share' },
          { story_id: null, entity_id: followed[0]!.id, delivery_type: 'direct' },
        ],
        feedOptions,
      ),
    ).toEqual({})
  })
})
