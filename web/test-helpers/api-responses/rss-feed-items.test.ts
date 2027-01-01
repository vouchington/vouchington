import { describe, expect, it } from 'vitest'
import {
  makeRssFeed,
  makeRssFeedItem,
  makeRssFeedItemCategory,
  makeRssFeedItemTopic,
  makeRssFeedItemsFeedResponse,
} from './rss-feed-items'
import type { RssFeedItem } from '@/types/rss-feed-items'

describe('RSS feed item API response factories', () => {
  it('builds a default serialized RSS feed item', () => {
    const item: RssFeedItem = makeRssFeedItem()

    expect(item).toMatchObject({
      __entity_type: 'rss_feed_item',
      id: 'item-1',
      published_at: '2026-01-01T00:00:00Z',
      lingua_rs_detected_language: null,
      data: { title: 'Test Article' },
      url: { id: 'url-1', url: 'https://example.com/article' },
      rss_feed: {
        __entity_type: 'rss_feed',
        id: 'feed-1',
        title: 'Example Feed',
        feed_type: 'article',
      },
      categories: [
        {
          id: 'category-1',
          category_text: '#Travel',
          topic: {
            id: 'topic-1',
            name: 'Tech',
            slug: 'tech',
            topic_type: 'topic',
          },
        },
      ],
    })
  })

  it('applies nested item overrides without dropping required fields', () => {
    const item = makeRssFeedItem({
      id: 'item-2',
      data: { title: 'Override Title', description: 'Override summary' },
      url: { id: 'url-2' },
      rss_feed: { id: 'feed-2', title: 'Override Feed', topic: { slug: 'override-topic' } },
    })

    expect(item.id).toBe('item-2')
    expect(item.data).toMatchObject({
      title: 'Override Title',
      description: 'Override summary',
    })
    expect(item.url).toEqual({ id: 'url-2', url: 'https://example.com/article' })
    expect(item.rss_feed).toMatchObject({ id: 'feed-2', title: 'Override Feed' })
    expect(item.rss_feed.topic).toMatchObject({ id: 'topic-1', slug: 'override-topic' })
  })

  it('builds plain-text and topic-linked category fixtures', () => {
    const topic = makeRssFeedItemTopic({ id: 'topic-2', name: 'Security', slug: 'security' })
    const plain = makeRssFeedItemCategory({ category_text: 'Open Source' })
    const linked = makeRssFeedItemCategory({
      id: 'rel-topic-2',
      category_text: 'security',
      topic,
    })

    expect(plain).toEqual({
      id: null,
      category_text: 'Open Source',
      topic: null,
    })
    expect(linked).toEqual({
      id: 'rel-topic-2',
      category_text: 'security',
      topic,
    })
  })

  it('preserves explicit null values in optional serialized fields', () => {
    const feed = makeRssFeed({ podcast_show: null })
    const category = makeRssFeedItemCategory({ id: null, topic: null })
    const item = makeRssFeedItem({ lingua_rs_detected_language: null, categories: [category] })

    expect(feed.podcast_show).toBeNull()
    expect(item.lingua_rs_detected_language).toBeNull()
    expect(item.categories[0]).toBe(category)
  })

  it('builds a feed response with derived result refs and item maps', () => {
    const item = makeRssFeedItem({ id: 'item-2', published_at: '2026-02-01T00:00:00Z' })

    const response = makeRssFeedItemsFeedResponse({ rssFeedItems: [item] })

    expect(response.results).toEqual([
      {
        __entity_type: 'rss_feed_item',
        id: 'item-2',
        published_at: '2026-02-01T00:00:00Z',
        story_id: null,
      },
    ])
    expect(response.rss_feed_items).toEqual({ 'item-2': item })
    expect(response.rss_feed_item_elections).toEqual({})
    expect(response.page_info).toEqual({
      has_next_page: false,
      start_cursor: null,
      end_cursor: null,
    })
  })
})
