import '@/test-helpers/components/shared/server-boundaries.mock-support'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import {
  NewsHistoryProvider,
  NewsHistorySlot,
  PublishNewsHistory,
} from '@/components/news/news-history-slot'
import { RssArticle } from './stepped-rss-article'
import { RssFeedItemModal } from './rss-feed-item-modal'
import { ITEM_ID, rssFeedItem, videoEmbed } from '@/test-helpers/rss-feed-item-modal'
import type { RssFeedItemResponseBody } from '@/types/api-responses'

const mockGetRssFeedItem = vi.hoisted(() =>
  vi.fn<(id: string) => Promise<RssFeedItemResponseBody | null>>(),
)
const mockRssFeedItemViewTracker = vi.hoisted(() =>
  vi.fn<(props: { itemId: string }) => null>(() => null),
)

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
createNavMock().setSearchParams('rss_item=current')

vi.mock(import('@/lib/api/server'), () => ({
  getRssFeedItem: mockGetRssFeedItem,
}))
vi.mock(import('./rss-feed-item-modal-shell'), () => ({
  RssFeedItemModalShell: ({ children, title }: { children: ReactNode; title: string | null }) => (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  ),
}))
vi.mock(import('@/components/news/news-item-actions'), () => ({
  NewsItemActions: () => <div data-testid='news-item-actions' />,
}))
vi.mock(import('@/components/news/news-item-header'), () => ({
  NewsItemHeader: () => <div data-testid='news-item-header' />,
}))
vi.mock(
  import('./rss-feed-item-follow-context'),
  () =>
    ({
      default: () => null,
    }) as unknown as typeof import('./rss-feed-item-follow-context'),
)

vi.mock(import('./rss-feed-item-view-tracker'), () => ({
  RssFeedItemViewTracker: mockRssFeedItemViewTracker,
}))
vi.mock(import('@/components/feed/podcast-episode-player'), () => ({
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

vi.mock(import('./rss-item-navigation'), () => ({
  RssItemRoute: ({ initialResponse, missingId, children }) =>
    initialResponse ? (
      <RssArticle
        closeUrl='/news'
        response={initialResponse}
        initialFollowContext={children}
      />
    ) : (
      <p>{missingId ? `missing ${missingId}` : 'list only'}</p>
    ),
}))

describe('RssFeedItemModal', () => {
  it('loads an article only when the address names one', async () => {
    mockGetRssFeedItem.mockReset().mockResolvedValue(null)
    const view = render(await RssFeedItemModal({ searchParams: {} }))
    expect(screen.getByText('list only')).toBeVisible()
    expect(mockGetRssFeedItem).not.toHaveBeenCalled()

    view.rerender(await RssFeedItemModal({ searchParams: { rss_item: ITEM_ID } }))
    expect(screen.getByText(`missing ${ITEM_ID}`)).toBeVisible()
  })

  it.each(['article', 'audio', 'video'] as const)(
    'updates Recently viewed on open for articles only (%s)',
    async media_type => {
      mockGetRssFeedItem.mockResolvedValue({
        rss_feed_item: { ...rssFeedItem, media_type },
        rss_feed_item_embeds: { [ITEM_ID]: videoEmbed },
        rss_feed_item_election: null,
        content_html: null,
        bookmarks: {},
      })
      render(
        <NewsHistoryProvider>
          <PublishNewsHistory items={[]} />
          <NewsHistorySlot />
          {await RssFeedItemModal({ searchParams: { rss_item: ITEM_ID } })}
        </NewsHistoryProvider>,
      )
      const link = screen.queryByRole('link', { name: 'YouTube RSS video' })
      expect(link !== null).toBe(media_type === 'article')
    },
  )

  it('renders the description and YouTube metadata from the feed item payload', async () => {
    mockGetRssFeedItem.mockResolvedValue({
      rss_feed_item: rssFeedItem,
      rss_feed_item_election: null,
      content_html: null,
      bookmarks: {},
    } satisfies RssFeedItemResponseBody)

    render(
      await RssFeedItemModal({
        searchParams: { rss_item: ITEM_ID },
      }),
    )

    expect(screen.getByText('Description from the YouTube RSS media payload.')).toBeInTheDocument()
    expect(screen.getByText(/12 views/)).toBeInTheDocument()
    expect(mockRssFeedItemViewTracker).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: ITEM_ID }),
      undefined,
    )
  })

  it.each([
    ['ar', 'ar', 'rtl'],
    ['unknown', null, 'auto'],
  ])('marks plain-text fallback content for detected language %s', async (detected, lang, dir) => {
    mockGetRssFeedItem.mockResolvedValue({
      rss_feed_item: { ...rssFeedItem, lingua_rs_detected_language: detected },
      rss_feed_item_election: null,
      content_html: null,
      bookmarks: {},
    } satisfies RssFeedItemResponseBody)

    render(
      await RssFeedItemModal({
        searchParams: { rss_item: ITEM_ID },
      }),
    )

    const fallback = screen
      .getByText('Description from the YouTube RSS media payload.')
      .closest('p')
    expect(fallback?.getAttribute('lang')).toBe(lang ?? '')
    expect(fallback).toHaveAttribute('dir', dir)
  })

  it('uses embed preview text when the RSS item has no title or summary', async () => {
    mockGetRssFeedItem.mockResolvedValue({
      rss_feed_item: {
        ...rssFeedItem,
        data: {
          link: rssFeedItem.data.link,
          guid: rssFeedItem.data.guid,
          video_platform: 'youtube',
        },
      },
      rss_feed_item_embeds: {
        [ITEM_ID]: {
          ...videoEmbed,
          title: 'Embed-only title',
          description: 'Embed-only description',
        },
      },
      rss_feed_item_election: null,
      content_html: null,
      bookmarks: {},
    } satisfies RssFeedItemResponseBody)

    render(
      await RssFeedItemModal({
        searchParams: { rss_item: ITEM_ID },
      }),
    )

    expect(screen.getByRole('heading', { name: 'Embed-only title' })).toBeInTheDocument()
    expect(screen.getByText('Embed-only description')).toBeInTheDocument()
    expect(screen.queryByText('No article summary available.')).toBeNull()
  })

  it('renders only the authoritative video player when RSS data also has an audio enclosure', async () => {
    mockGetRssFeedItem.mockResolvedValue({
      rss_feed_item: {
        ...rssFeedItem,
        data: {
          ...rssFeedItem.data,
          media_type: 'audio',
          enclosure_url: 'https://example.com/episode.mp3',
        },
      },
      rss_feed_item_embeds: {
        [ITEM_ID]: { ...videoEmbed, player_url: 'https://player.vimeo.com/video/987654321' },
      },
      rss_feed_item_election: null,
      content_html: null,
      bookmarks: {},
    } satisfies RssFeedItemResponseBody)

    const { container } = render(
      await RssFeedItemModal({
        searchParams: { rss_item: ITEM_ID },
      }),
    )

    expect(container.querySelector('[data-pw="video-embed-play-button"]')).not.toBeNull()
    expect(container.querySelector('[data-pw="podcast-episode-player"]')).toBeNull()
  })

  it('plays a sidecar enclosure when RSS also has an enclosure', async () => {
    mockGetRssFeedItem.mockResolvedValue({
      rss_feed_item: {
        ...rssFeedItem,
        data: {
          ...rssFeedItem.data,
          media_type: 'audio',
          enclosure_url: 'https://example.com/rss-episode.mp3',
          enclosure_type: 'audio/mpeg',
          duration_seconds: 84,
        },
      },
      rss_feed_item_embeds: {
        [ITEM_ID]: {
          ...videoEmbed,
          media_type: 'audio',
          video_id: null,
          video_platform: null,
          player_url: null,
          enclosure_url: 'https://example.com/crawled-episode.mp3',
          enclosure_type: null,
          duration_seconds: null,
          thumbnail_url: '/sideload/selected-cover?w=640',
        },
      },
      rss_feed_item_election: null,
      content_html: null,
      bookmarks: {},
    } satisfies RssFeedItemResponseBody)

    const { container } = render(
      await RssFeedItemModal({
        searchParams: { rss_item: ITEM_ID },
      }),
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
