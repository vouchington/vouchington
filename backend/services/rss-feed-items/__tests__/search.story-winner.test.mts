import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  insertTestStory,
  setTestItemStoryId,
  insertTestRssFeedDirect,
  setTestRssFeedItemVotes,
} from '@voucha/test-helpers'
import { searchRssFeedItems } from '../search.mts'
import { upsertRssFeedItems } from '../upsert.mts'

async function insertItems(feedId: string, isoDates: readonly string[]): Promise<string[]> {
  const items = await upsertRssFeedItems(
    feedId,
    isoDates.map(isoDate => {
      const guid = randomUUID()
      return { guid, link: `https://example.com/${guid}`, title: 'Story member', isoDate }
    }),
  )
  return items.map(item => item.id)
}

async function searchAllPages(feedId: string): Promise<string[]> {
  const seen: string[] = []
  let after: string | undefined
  for (let page = 0; page < 5; page++) {
    const result = await searchRssFeedItems({ rss_feed_ids: [feedId], limit: 1, after })
    seen.push(...result.results.map(item => item.id))
    if (!result.page_info.has_next_page) return seen
    after = result.page_info.end_cursor!
  }
  throw new Error('Search did not reach its last page')
}

describe('RSS search story winner', () => {
  it('lists an eligible official item over more-voted members', async () => {
    const feed = await insertTestRssFeedDirect({})
    const [official, voted] = await insertItems(feed.id, [
      '2025-06-01T00:00:00Z',
      '2025-06-02T00:00:00Z',
    ])
    const story = await insertTestStory({ officialRssFeedItemId: official! })
    await Promise.all([
      setTestItemStoryId(official!, story.id),
      setTestItemStoryId(voted!, story.id),
      setTestRssFeedItemVotes(voted!, 50),
    ])

    const page = await searchRssFeedItems({ rss_feed_ids: [feed.id], limit: 10 })
    expect(page.results.map(item => item.id)).toEqual([official])
  })

  it('falls back to the most-voted eligible member, then the highest id, when the official item is filtered out', async () => {
    const [feed, otherFeed] = await Promise.all([
      insertTestRssFeedDirect({}),
      insertTestRssFeedDirect({}),
    ])
    const [[tiedA, tiedB, lower], [official]] = await Promise.all([
      insertItems(feed.id, [
        '2025-06-01T00:00:00Z',
        '2025-06-02T00:00:00Z',
        '2025-06-03T00:00:00Z',
      ]),
      insertItems(otherFeed.id, ['2025-06-04T00:00:00Z']),
    ])
    const story = await insertTestStory({ officialRssFeedItemId: official! })
    await Promise.all([
      ...[tiedA!, tiedB!, lower!, official!].map(id => setTestItemStoryId(id, story.id)),
      setTestRssFeedItemVotes(tiedA!, 5),
      setTestRssFeedItemVotes(tiedB!, 5),
      setTestRssFeedItemVotes(lower!, 1),
    ])
    const highestTiedId = [tiedA!, tiedB!].toSorted().at(-1)

    const page = await searchRssFeedItems({ rss_feed_ids: [feed.id], limit: 10 })
    expect(page.results.map(item => item.id)).toEqual([highestTiedId])
  })

  it('keeps the same winner on later pages, whatever the cursor', async () => {
    const feed = await insertTestRssFeedDirect({})
    // Newest first: the winner, an unrelated item, then a less-voted member of the same story
    // that sits after the first page's cursor.
    const [winner, unrelated, lower] = await insertItems(feed.id, [
      '2025-06-03T00:00:00Z',
      '2025-06-02T00:00:00Z',
      '2025-06-01T00:00:00Z',
    ])
    const story = await insertTestStory()
    await Promise.all([
      setTestItemStoryId(winner!, story.id),
      setTestItemStoryId(lower!, story.id),
      setTestRssFeedItemVotes(winner!, 5),
      setTestRssFeedItemVotes(lower!, 1),
    ])

    expect(await searchAllPages(feed.id)).toEqual([winner, unrelated])
  })
})
