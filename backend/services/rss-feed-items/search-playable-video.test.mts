import { describe, it, expect } from 'vitest'
import { insertTestRssFeedDirect } from '@voucha/test-helpers'
import { searchRssFeedItems } from './search.mts'
import { upsertRssFeedItems } from './upsert.mts'

describe('video search', () => {
  it('pages playable videos before LIMIT and keeps outbound cards in the source', async () => {
    const feed = await insertTestRssFeedDirect({})
    const video = (day: number) => ({
      link: `https://example.com/${feed.id}/${day}`,
      guid: `${feed.id}-${day}`,
      title: `Video ${day}`,
      pubDate: `2025-01-0${day}T00:00:00Z`,
      media_type: 'video' as const,
    })
    await upsertRssFeedItems(feed.id, [
      { ...video(5), enclosure_type: 'video/mp4', enclosure_url: 'https://example.com/no.mp4' },
      { ...video(4), video_platform: 'youtube', video_id: 'dQw4w9WgXcQ' },
      video(3),
      { ...video(2), enclosure_type: 'video/mp4', enclosure_url: 'https://cdn.twit.tv/show.mp4' },
      { ...video(1), link: 'https://video.blender.org/w/wrEpKc4wSktR52Sa58tjw9' },
    ])
    const source = await searchRssFeedItems({ rss_feed_ids: [feed.id] })
    expect(source.results).toHaveLength(5)
    const options = { rss_feed_ids: [feed.id], media_types: ['video' as const], limit: 2 }
    const first = await searchRssFeedItems(options)
    expect(first.results.map(item => item.id)).toEqual([source.results[1].id, source.results[3].id])
    expect(first.page_info.has_next_page).toBe(true)
    const next = await searchRssFeedItems({ ...options, after: first.page_info.end_cursor! })
    expect(next.results.map(item => item.id)).toEqual([source.results[4].id])
    expect(next.page_info.has_next_page).toBe(false)

    await upsertRssFeedItems(feed.id, [
      {
        ...video(5),
        enclosure_type: 'video/mp4',
        enclosure_url: 'https://cdn.twit.tv/now-approved.mp4',
      },
    ])
    const updated = await searchRssFeedItems(options)
    expect(updated.results[0].id).toBe(source.results[0].id)
  })
})
