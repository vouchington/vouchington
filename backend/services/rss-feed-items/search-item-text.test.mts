import { describe, it, expect } from 'vitest'
import { insertTestRssFeedDirect } from '@voucha/test-helpers'
import { searchRssFeedItems } from './search.mts'
import { upsertRssFeedItems } from './upsert.mts'

describe('search by item text', () => {
  it('finds body and description words but not link URLs', async () => {
    const feed = await insertTestRssFeedDirect({})
    await upsertRssFeedItems(feed.id, [
      {
        link: `https://example.com/${feed.id}`,
        guid: feed.id,
        title: 'Title',
        markdown: '![](https://example.com/i.png) [walrus](https://example.com/zebra_(ocelot))',
        description: 'Penguin',
      },
    ])
    const count = async (text_search_query: string) =>
      (await searchRssFeedItems({ rss_feed_ids: [feed.id], text_search_query })).results.length

    expect(await count('walrus')).toBe(1)
    expect(await count('penguin')).toBe(1)
    expect(await count('zebra')).toBe(0)
    expect(await count('ocelot')).toBe(0)
  })
})
