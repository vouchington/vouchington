import '@/test-helpers/components/news/news-item-card.mock-support'

import { describe, it, expect, vi } from 'vitest'
import { makeRssFeedItem, makeRssFeedItemTopic } from '@/test-helpers/api-responses'
import * as events from '@/lib/api/client/events'
import { fireEvent, render, screen } from '@testing-library/react'
import { NewsItemCard } from '../news-item-card'
import type { RssFeedItem } from '@/types/rss-feed-items'
import type { UrlEmbed } from '@/types/api-responses'

vi.mock(import('../podcast-episode-player'), () => ({
  PodcastEpisodePlayer: ({
    episode,
  }: {
    episode: { enclosureUrl: string; title: string; coverArtUrl?: string }
  }) => (
    <div
      data-pw='podcast-episode-player'
      data-enclosure-url={episode.enclosureUrl}
      data-title={episode.title}
      data-cover-art-url={episode.coverArtUrl}
    />
  ),
}))

const mockItem: RssFeedItem = makeRssFeedItem({
  id: 'item-1',
  published_at: '2025-01-15T10:00:00Z',
  data: {
    link: 'https://example.com/article1',
    guid: 'test-guid-1',
    title: 'Test Article Title',
    description: 'This is a test article excerpt.',
  },
  url: { id: 'url-1', url: 'https://example.com/article1' },
  rss_feed: {
    id: 'rss-feed-1',
    title: 'Tech Weekly',
    topic: makeRssFeedItemTopic({
      id: 'topic-1',
      name: 'Technology',
      slug: 'technology',
      topic_type: 'card',
    }),
  },
})

const videoEmbed: UrlEmbed = {
  rss_feed_item_id: 'item-1',
  source_url: 'https://example.com/article1',
  media_type: 'video',
  video_id: 'abc123',
  video_platform: 'youtube',
  player_url: 'https://www.youtube-nocookie.com/embed/abc123',
  player_width: 640,
  player_height: 360,
  enclosure_url: null,
  enclosure_type: null,
  duration_seconds: null,
  thumbnail_url: null,
  title: 'Embedded video',
  description: null,
  provider_name: null,
  markdown: null,
  show_id: null,
  show_title: null,
  show_topic_slug: null,
  show_topic_type: null,
  embed_metadata: null,
  meta_tags: null,
  embed_oembed_url: null,
  embed_oembed_resolved_at: null,
}

describe('NewsItemCard content language', () => {
  it.each(['article', 'audio', 'video'] as const)(
    'observes modified and middle %s title clicks without cancelling navigation',
    mediaType => {
      const item = { ...mockItem, media_type: mediaType }
      using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
      render(
        <NewsItemCard
          item={item}
          view='compact'
        />,
      )
      const link = screen.getByRole('link', { name: /Test Article Title/ })
      expect(fireEvent.click(link, { metaKey: true })).toBe(true)
      const auxClick = (button: number) =>
        fireEvent(link, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button }))
      expect(auxClick(1)).toBe(true)
      const click = {
        type: 'click',
        page_kind: 'rss_feed_item',
        page_id: 'item-1',
        target_kind: 'article_url',
      }
      expect(queue.mock.calls).toEqual([[click], [click]])
      expect(auxClick(2)).toBe(true)
      expect(queue).toHaveBeenCalledTimes(2)
    },
  )

  it('marks the original excerpt with the detected language', () => {
    const item: RssFeedItem = {
      ...mockItem,
      lingua_rs_detected_language: 'ar',
    }
    render(<NewsItemCard item={item} />)

    const excerpt = screen.getByText('This is a test article excerpt.')
    expect(excerpt).toHaveAttribute('lang', 'ar')
    expect(excerpt).toHaveAttribute('dir', 'rtl')

    const title = screen.getByText('Test Article Title')
    expect(title).toHaveAttribute('lang', 'ar')
    expect(title).toHaveAttribute('dir', 'rtl')
    expect(title.closest('a')).toHaveAttribute('data-pw', 'news-item-title-link')
  })

  it('normalizes a regional detected language tag and marks an unsupported one with an empty lang', () => {
    const { rerender } = render(
      <NewsItemCard item={{ ...mockItem, lingua_rs_detected_language: 'fr-CA' }} />,
    )
    expect(screen.getByText('This is a test article excerpt.')).toHaveAttribute('lang', 'fr')

    rerender(<NewsItemCard item={{ ...mockItem, lingua_rs_detected_language: 'unknown' }} />)
    const excerpt = screen.getByText('This is a test article excerpt.')
    expect(excerpt).toHaveAttribute('lang', '')
    expect(excerpt).toHaveAttribute('dir', 'auto')
  })

  it('leaves the untitled fallback outside the content language', () => {
    const item: RssFeedItem = {
      ...mockItem,
      lingua_rs_detected_language: 'ar',
      data: { ...mockItem.data, title: undefined },
    }
    render(<NewsItemCard item={item} />)

    const fallback = screen.getByText('Untitled')
    expect(fallback).not.toHaveAttribute('lang')
    expect(fallback).not.toHaveAttribute('dir')
  })
})

describe('NewsItemCard compact view', () => {
  it('renders title and source but not excerpt', () => {
    render(
      <NewsItemCard
        item={mockItem}
        view='compact'
      />,
    )
    expect(screen.getByText('Test Article Title')).toBeInTheDocument()
    expect(screen.getByText('Tech Weekly')).toBeInTheDocument()
    expect(screen.queryByText('This is a test article excerpt.')).toBeNull()
  })

  it('does not render "Show more" link', () => {
    const item: RssFeedItem = {
      ...mockItem,
      data: {
        ...mockItem.data,
        description: 'Short excerpt.',
        markdown: 'Full long content here.',
      },
    }
    render(
      <NewsItemCard
        item={item}
        view='compact'
      />,
    )
    expect(screen.queryByText('Show more')).toBeNull()
  })
})

describe('NewsItemCard media precedence', () => {
  it('renders only the authoritative video player when RSS data also has an audio enclosure', () => {
    const mixedItem: RssFeedItem = {
      ...mockItem,
      data: {
        ...mockItem.data,
        media_type: 'audio',
        enclosure_url: 'https://example.com/episode.mp3',
      },
    }
    const { container } = render(
      <NewsItemCard
        item={mixedItem}
        embed={{ ...videoEmbed, player_url: 'https://player.vimeo.com/video/987654321' }}
      />,
    )

    expect(container.querySelector('[data-pw="video-embed-play-button"]')).not.toBeNull()
    expect(container.querySelector('[data-pw="podcast-episode-player"]')).toBeNull()
  })

  it('plays a sidecar enclosure when RSS also has an enclosure', () => {
    const itemWithRssEnclosure: RssFeedItem = {
      ...mockItem,
      data: {
        ...mockItem.data,
        media_type: 'audio',
        enclosure_url: 'https://example.com/rss-episode.mp3',
        enclosure_type: 'audio/mpeg',
        duration_seconds: 84,
      },
    }
    const audioEmbed: UrlEmbed = {
      ...videoEmbed,
      media_type: 'audio',
      video_id: null,
      video_platform: null,
      player_url: null,
      enclosure_url: 'https://example.com/crawled-episode.mp3',
      enclosure_type: null,
      duration_seconds: null,
      thumbnail_url: '/sideload/selected-cover?w=640',
    }

    const { container } = render(
      <NewsItemCard
        item={itemWithRssEnclosure}
        embed={audioEmbed}
      />,
    )

    expect(container.querySelector('[data-pw="podcast-episode-player"]')).toHaveAttribute(
      'data-enclosure-url',
      'https://example.com/crawled-episode.mp3',
    )
    expect(container.querySelector('[data-pw="podcast-episode-player"]')).toHaveAttribute(
      'data-title',
      'Embedded video',
    )
    expect(container.querySelector('[data-pw="podcast-episode-player"]')).toHaveAttribute(
      'data-cover-art-url',
      '/sideload/selected-cover?w=640',
    )
  })
})
