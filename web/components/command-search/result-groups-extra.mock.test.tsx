import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  CommunityResults,
  DomainResults,
  FediverseResults,
  NewsResults,
} from '../command-search/result-groups-extra'
import { ListResults } from '../command-search/result-groups-lists'
import { PeopleResults, SourceResults } from '../command-search/result-groups-people-sources'
import { EMPTY_RESULTS, type SearchResults, type SearchTab } from '../command-search-data'

vi.mock(
  import('@/components/ui/command'),
  () =>
    ({
      CommandGroup: ({
        children,
        heading,
        ...props
      }: {
        children: React.ReactNode
        heading: string
      }) => (
        <section
          aria-label={heading}
          {...props}
        >
          {children}
        </section>
      ),
      CommandItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    }) as unknown as typeof import('@/components/ui/command'),
)

vi.mock(import('../command-search/command-link-item'), () => ({
  CommandLinkItem: ({
    href,
    label,
    onOpenChange,
    pushRoute,
  }: {
    href: string
    external: boolean
    label: Parameters<
      typeof import('../command-search/command-link-item').CommandLinkItem
    >[0]['label']
    sublabel: string
    onOpenChange: (open: boolean) => void
    pushRoute?: (href: string) => void
  }) => (
    <button
      type='button'
      data-href={href}
      onClick={() => {
        pushRoute?.(href)
        onOpenChange(false)
      }}
    >
      {label.kind === 'ui-text' || label.kind === 'third-party-text'
        ? label.text
        : label.kind === 'rss-item-title'
          ? label.title?.trim()
            ? label.title
            : label.fallback
          : label.content.text}
    </button>
  ),
}))

function makeResults(overrides: Partial<SearchResults>): SearchResults {
  return { ...EMPTY_RESULTS, ...overrides }
}

describe('extra command search result groups', () => {
  it('links lists to their page, on the all and lists tabs only', () => {
    const pushRoute = vi.fn<(href: string) => void>()
    const lists = (activeTab: SearchTab) => (
      <ListResults
        activeTab={activeTab}
        onOpenChange={vi.fn<(open: boolean) => void>()}
        pushRoute={pushRoute}
        results={makeResults({ lists: [{ id: 'list-1', name: 'Travel cards' }] })}
      />
    )
    const { rerender } = render(lists('lists'))
    fireEvent.click(screen.getByRole('button', { name: 'Travel cards' }))
    expect(pushRoute).toHaveBeenCalledWith('/list/list-1')

    rerender(lists('all'))
    expect(screen.getByRole('region', { name: 'Lists' })).toBeInTheDocument()
    rerender(lists('sources'))
    expect(screen.queryByRole('region', { name: 'Lists' })).toBeNull()
  })

  it('links sources to their topic page and names their kind, on the all and sources tabs only', () => {
    const pushRoute = vi.fn<(href: string) => void>()
    const sources = (activeTab: SearchTab) => (
      <SourceResults
        activeTab={activeTab}
        onOpenChange={vi.fn<(open: boolean) => void>()}
        pushRoute={pushRoute}
        results={makeResults({
          sources: [
            {
              id: 'source-1',
              title: 'Planet Money',
              feed_type: 'podcast',
              rss_feed_url: { url: 'https://podcast.example.com/feed.xml' },
              home_page_url: null,
              topic: { id: 't1', name: 'Money', slug: 'planet-money', topic_type: 'rss_feed' },
            },
          ],
        })}
      />
    )
    const { rerender } = render(sources('sources'))
    const link = screen.getByRole('button', { name: 'Planet Money (Podcast)' })
    fireEvent.click(link)
    expect(pushRoute).toHaveBeenCalledWith(link.dataset.href)
    expect(link.dataset.href).toMatch(/\/planet-money\/latest$/)

    rerender(sources('all'))
    expect(screen.getByRole('region', { name: 'Sources' })).toBeInTheDocument()
    rerender(sources('people'))
    expect(screen.queryByRole('region', { name: 'Sources' })).toBeNull()
  })

  it('links people to their profiles, on the all and people tabs only', () => {
    const pushRoute = vi.fn<(href: string) => void>()
    const people = (activeTab: SearchTab) => (
      <PeopleResults
        activeTab={activeTab}
        onOpenChange={vi.fn<(open: boolean) => void>()}
        pushRoute={pushRoute}
        results={makeResults({ people: [{ id: 'user-1', username: 'ada' }] })}
      />
    )
    const { rerender } = render(people('people'))
    fireEvent.click(screen.getByRole('button', { name: '@ada' }))
    expect(pushRoute).toHaveBeenCalledWith('/user/ada')

    rerender(people('all'))
    expect(screen.getByRole('region', { name: 'People' })).toBeInTheDocument()
    rerender(people('topics'))
    expect(screen.queryByRole('region', { name: 'People' })).toBeNull()
  })

  it('passes news results with outbound UTM href to CommandLinkItem and closes the dialog', () => {
    const onOpenChange = vi.fn<(open: boolean) => void>()

    render(
      <NewsResults
        activeTab='news'
        onOpenChange={onOpenChange}
        results={makeResults({
          news: [
            {
              id: 'news-1',
              url: { url: 'https://example.com/article' },
              data: { title: 'Tom &amp; Jerry' },
              rss_feed: { title: 'Daily Feed' },
            },
          ],
        } as Partial<SearchResults>)}
      />,
    )

    const button = screen.getByText('Tom & Jerry').closest('button')
    expect(button).toHaveAttribute(
      'data-href',
      expect.stringContaining('https://example.com/article?utm_source=voucha'),
    )
    fireEvent.click(button!)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('routes community results and closes the dialog', () => {
    const pushRoute = vi.fn<(href: string) => void>()
    const onOpenChange = vi.fn<(open: boolean) => void>()

    render(
      <CommunityResults
        activeTab='all'
        onOpenChange={onOpenChange}
        pushRoute={pushRoute}
        results={makeResults({
          communities: [{ id: 'community-1', slug: 'test-community', name: 'Test Community' }],
        } as Partial<SearchResults>)}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /test community/i }))

    expect(pushRoute).toHaveBeenCalledWith('/communities/test-community')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('routes domain results and closes the dialog', () => {
    const pushRoute = vi.fn<(href: string) => void>()
    const onOpenChange = vi.fn<(open: boolean) => void>()

    render(
      <DomainResults
        activeTab='all'
        onOpenChange={onOpenChange}
        pushRoute={pushRoute}
        results={makeResults({
          domains: [{ id: 'domain-1', hostname: 'example.com' }],
        } as Partial<SearchResults>)}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /example\.com/i }))

    expect(pushRoute).toHaveBeenCalledWith('/domain/example.com')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('renders Fediverse results with provider label and outbound UTM href', () => {
    const onOpenChange = vi.fn<(open: boolean) => void>()

    render(
      <FediverseResults
        activeTab='fediverse'
        onOpenChange={onOpenChange}
        results={makeResults({
          fediverse: [
            {
              provider: 'peertube',
              result_type: 'video',
              external_url: 'https://videos.example/watch/1',
              title: 'Test Video',
              summary: 'A video result',
              author_name: 'Alice',
              author_url: 'https://videos.example/accounts/alice',
              published_at: '2026-07-09T12:34:56Z',
              source_hostname: 'videos.example',
            },
            {
              provider: 'bluesky',
              result_type: 'post',
              external_url: 'https://social.example/post/1',
              title: 'Test Post',
              summary: 'A post result',
              author_name: null,
              author_url: null,
              published_at: null,
              source_hostname: 'social.example',
            },
            {
              provider: 'mastodon',
              result_type: 'post',
              external_url: 'javascript:alert(1)',
              title: 'Unsafe Post',
              summary: null,
              author_name: null,
              author_url: null,
              published_at: null,
              source_hostname: 'social.example',
            },
          ],
        } as Partial<SearchResults>)}
      />,
    )

    const videoButton = screen.getByRole('button', { name: /test video/i })
    expect(videoButton).toHaveAttribute(
      'data-href',
      expect.stringContaining('https://videos.example/watch/1?utm_source=voucha'),
    )
    expect(screen.getByRole('button', { name: /test post/i })).toHaveAttribute(
      'data-href',
      expect.stringContaining('https://social.example/post/1?utm_source=voucha'),
    )
    expect(screen.getByText('Unsafe Post')).toBeInTheDocument()
    expect(screen.getByText('Unsafe Post')).toHaveAttribute('dir', 'auto')
    expect(screen.getByText('Unsafe Post')).toHaveAttribute('lang', '')
    expect(screen.queryByRole('button', { name: /unsafe post/i })).not.toBeInTheDocument()
    fireEvent.click(videoButton)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
