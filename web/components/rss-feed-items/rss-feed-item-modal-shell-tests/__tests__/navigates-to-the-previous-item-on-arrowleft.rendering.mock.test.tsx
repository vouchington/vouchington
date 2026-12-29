import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as events from '@/lib/api/client/events'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { RssFeedItemModalShell } from '../../rss-feed-item-modal-shell'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

const mockNav = createNavMock()
vi.mock(import('../../rss-item-navigation-context'), () => ({
  useRssItemNavigation: () => mockNav,
}))

mockNav.setSearchParams('rss_item=item-1')
mockNav.setPathname('/news')
const mockScrollIntoView = vi.fn<VitestLooseMock>()
const originalScrollIntoView = Element.prototype.scrollIntoView

let mockNavContext: { orderedItemIds: string[] } | null = null

vi.mock(
  import('@/lib/rss-item-nav-context'),
  () =>
    ({
      useRssItemNav: () => mockNavContext,
    }) as unknown as typeof import('@/lib/rss-item-nav-context'),
)

const DEFAULT_PROPS = {
  closeUrl: '/news',
  currentItemId: 'item-1',
  title: 'Item',
} as const

describe('RssFeedItemModalShell rendering', () => {
  beforeEach(() => {
    mockNav.reset()
    mockNav.setSearchParams('rss_item=item-1')
    mockNav.setPathname('/news')
    mockScrollIntoView.mockReset()
    Element.prototype.scrollIntoView = mockScrollIntoView
    mockNavContext = null
  })

  afterEach(() => {
    if (originalScrollIntoView) {
      Element.prototype.scrollIntoView = originalScrollIntoView
    } else {
      delete (Element.prototype as { scrollIntoView?: Element['scrollIntoView'] }).scrollIntoView
    }
  })

  it('marks previous and next buttons as aria-disabled when no navigation context exists', () => {
    render(
      <RssFeedItemModalShell {...DEFAULT_PROPS}>
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    expect(screen.getByRole('button', { name: /previous/i })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.getByRole('button', { name: /next/i })).toHaveAttribute('aria-disabled', 'true')
  })

  it('renders title as a link when titleUrl is provided', () => {
    render(
      <RssFeedItemModalShell
        {...DEFAULT_PROPS}
        source={{ itemId: 'item-1', urlId: 'url-1' }}
        title='Article Title'
        titleUrl='https://example.com/article'
      >
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    const titleLink = screen.getByRole('link', { name: 'Article Title' })
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    expect(fireEvent.click(titleLink, { detail: 0 })).toBe(true)
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'click',
      page_kind: 'rss_feed_item',
      page_id: 'item-1',
      target_kind: 'article_url',
      target_id: 'url-1',
    })
    expect(titleLink.getAttribute('href')).toBe('https://example.com/article')
    expect(titleLink.getAttribute('target')).toBe('_blank')
    expect(titleLink.getAttribute('rel')).toContain('noopener')
  })

  it('marks an authored modal title with the detected item language', () => {
    render(
      <RssFeedItemModalShell
        {...DEFAULT_PROPS}
        title='عنوان'
        detectedLanguage='ar'
        titleUrl='https://example.com/article'
      >
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    const title = screen.getByText('عنوان')
    expect(title).toHaveAttribute('lang', 'ar')
    expect(title).toHaveAttribute('dir', 'rtl')
    expect(title.closest('a')).toHaveAttribute('data-pw', 'rss-feed-item-modal-title-link')
  })

  it('renders title as plain text when titleUrl is not provided', () => {
    render(
      <RssFeedItemModalShell
        {...DEFAULT_PROPS}
        title='Plain Title'
      >
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    expect(screen.getByText('Plain Title')).toBeInTheDocument()
    // No anchor wrapping the title
    const links = screen.queryAllByRole('link', { name: 'Plain Title' })
    expect(links).toHaveLength(0)
  })

  it('renders title as plain text when titleUrl has a non-http(s) scheme', () => {
    const scriptUrl = `javascript:alert(1)`
    render(
      <RssFeedItemModalShell
        {...DEFAULT_PROPS}
        title='Unsafe Title'
        titleUrl={scriptUrl}
      >
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    expect(screen.getByText('Unsafe Title')).toBeInTheDocument()
    // No anchor must be rendered for unsafe schemes
    const links = screen.queryAllByRole('link', { name: 'Unsafe Title' })
    expect(links).toHaveLength(0)
  })

  it('renders Previous/Next buttons after the content in DOM order', () => {
    render(
      <RssFeedItemModalShell
        {...DEFAULT_PROPS}
        previousUrl='/news?rss_item=prev'
        nextUrl='/news?rss_item=next'
      >
        <div data-testid='article-content'>article</div>
      </RssFeedItemModalShell>,
    )

    const content = screen.getByTestId('article-content')
    const prev = screen.getByRole('button', { name: /previous/i })

    // Previous button must come after the content in DOM order
    expect(content.compareDocumentPosition(prev) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('describes the dialog regardless of props', () => {
    render(
      <RssFeedItemModalShell {...DEFAULT_PROPS}>
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('RSS item detail')
  })

  it('renders nav buttons as siblings of ScrollArea, not nested inside it', () => {
    render(
      <RssFeedItemModalShell
        {...DEFAULT_PROPS}
        previousUrl='/news?rss_item=prev'
        nextUrl='/news?rss_item=next'
      >
        <div data-testid='article-content'>article</div>
      </RssFeedItemModalShell>,
    )

    const prev = screen.getByRole('button', { name: /previous/i })
    const next = screen.getByRole('button', { name: /next/i })
    const article = screen.getByTestId('article-content')
    const scrollArea = article.closest('[data-radix-scroll-area-viewport]')

    // Nav buttons must NOT be descendants of the ScrollArea — they are siblings of it
    // in the DialogContent flex column. This is the structural invariant: scroll only
    // the article body; keep the nav row pinned outside the scroll container.
    expect(scrollArea).not.toBeNull()
    expect(scrollArea!.contains(prev)).toBe(false)
    expect(scrollArea!.contains(next)).toBe(false)
  })

  it('does not scroll the underlying page on initial modal open', async () => {
    render(
      <>
        <article data-rss-item-id='item-1'>card</article>
        <RssFeedItemModalShell {...DEFAULT_PROPS}>
          <div>content</div>
        </RssFeedItemModalShell>
      </>,
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
    expect(mockScrollIntoView).not.toHaveBeenCalled()
  })

  describe('title external-link icon', () => {
    it('renders an ExternalLink icon inside the title anchor when titleUrl is provided', () => {
      render(
        <RssFeedItemModalShell
          {...DEFAULT_PROPS}
          title='Test Article'
          titleUrl='https://example.com/article'
        >
          <div>content</div>
        </RssFeedItemModalShell>,
      )

      // Dialog renders via a portal to document.body, not inside container
      const titleAnchor = document.querySelector('a[href="https://example.com/article"]')
      expect(titleAnchor).not.toBeNull()
      const svgIcon = titleAnchor?.querySelector('svg')
      expect(svgIcon).not.toBeNull()
      // The icon must trail the text — last element child in the anchor
      expect(titleAnchor?.lastElementChild?.tagName.toLowerCase()).toBe('svg')
    })

    it('does not render an anchor or icon when titleUrl is absent', () => {
      render(
        <RssFeedItemModalShell
          {...DEFAULT_PROPS}
          title='No Link Article'
        >
          <div>content</div>
        </RssFeedItemModalShell>,
      )

      // Title text renders as plain text with no wrapping anchor when titleUrl is absent
      const titleEl = screen.getByText('No Link Article')
      expect(titleEl.closest('a')).toBeNull()
    })
  })
})
