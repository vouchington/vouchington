import { navMockModule } from '@/test-helpers/next-navigation-mock'
import '@/test-helpers/components/podcast.mock-support'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PodcastListItem } from '../podcast-list-item'
import type { ViewRssFeed } from '@/types/rss-feeds'

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('next/dynamic'), () => ({
  default: () => () => null,
}))

vi.mock(import('@/components/shared/follow-button'), () => ({
  FollowButton: () => null,
}))

// SourceListItemMeta calls useAuth() which requires AuthProvider; mock the whole component
// since this test file focuses on PodcastListItem's own rendering.
vi.mock(
  import('@/components/sources/source-list-item-meta'),
  () =>
    ({
      SourceListItemMeta: () => null,
    }) as unknown as typeof import('@/components/sources/source-list-item-meta'),
)

function makeFeed(overrides: Partial<ViewRssFeed> = {}): ViewRssFeed {
  return {
    __entity_type: 'rss_feed',
    id: 'feed-1',
    title: 'Test Podcast',
    is_enabled: true,
    is_discoverable: true,
    etag: null,
    last_modified_at: null,
    last_fetched_at: null,
    feed_type: 'podcast',
    rss_feed_url: { id: 'url-1', url: 'https://example.com/podcast.xml' },
    home_page_url: null,
    topic: { id: 'topic-1', name: 'Test Podcast', slug: 'test-podcast', topic_type: 'rss_feed' },
    ...overrides,
  }
}

describe('PodcastListItem', () => {
  it('renders the podcast title as a link', () => {
    render(<PodcastListItem feed={makeFeed()} />)
    expect(screen.getByText('Test Podcast (Podcast)')).toBeInTheDocument()
  })

  it('renders cover art when podcast_show provides a cover_art_url', () => {
    const feed = makeFeed({
      podcast_show: {
        itunes_author: 'NPR',
        itunes_owner_name: null,
        cover_art_url: '/sideload/test-cover.jpg',
        is_explicit: false,
        itunes_type: null,
      },
    })
    render(<PodcastListItem feed={feed} />)
    const img = screen.getByAltText('Test Podcast (Podcast) cover art')
    expect(img.getAttribute('src')).toBe('/sideload/test-cover.jpg')
  })

  it('renders a mic placeholder when no cover art is available', () => {
    render(<PodcastListItem feed={makeFeed()} />)
    expect(screen.getByTestId('mic-icon')).toBeInTheDocument()
  })

  it('renders the author name', () => {
    const feed = makeFeed({
      podcast_show: {
        itunes_author: 'NPR',
        itunes_owner_name: null,
        cover_art_url: null,
        is_explicit: false,
        itunes_type: null,
      },
    })
    render(<PodcastListItem feed={feed} />)
    expect(screen.getByText('NPR')).toBeInTheDocument()
  })

  it('renders the explicit badge when is_explicit is true', () => {
    const feed = makeFeed({
      podcast_show: {
        itunes_author: null,
        itunes_owner_name: null,
        cover_art_url: null,
        is_explicit: true,
        itunes_type: null,
      },
    })
    render(<PodcastListItem feed={feed} />)
    expect(screen.getByText('Explicit')).toBeInTheDocument()
  })

  it('renders linked category chips when topic_slug is set', () => {
    const feed = makeFeed({
      categories: [{ category_text: 'technology', topic_id: 'topic-2', topic_slug: 'technology' }],
    })
    render(<PodcastListItem feed={feed} />)
    const chip = screen.getByText('technology')
    expect(chip).toBeInTheDocument()
    const link = chip.closest('a')
    expect(link?.getAttribute('href')).toBe('/podcasts/technology')
  })

  it('renders unlinked category chips on a non-discoverable show', () => {
    const feed = makeFeed({
      is_discoverable: false,
      categories: [{ category_text: 'business', topic_id: 'topic-2', topic_slug: 'show-category' }],
    })
    render(<PodcastListItem feed={feed} />)
    expect(screen.getByText('business')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'business' })).toBeNull()
  })

  it('renders unlinked category chips when topic_slug is null', () => {
    const feed = makeFeed({
      categories: [{ category_text: 'business', topic_id: null, topic_slug: null }],
    })
    render(<PodcastListItem feed={feed} />)
    expect(screen.getByText('business')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'business' })).toBeNull()
  })
})
