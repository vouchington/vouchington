import '@/test-helpers/i18n/mock-json-messages'
import { get } from '@/test-helpers/lib/api/followed-feed-requests'
import { listsPage } from '@/test-helpers/app/lists-feed'
import { setClusterMockViewerId } from '@/test-helpers/components/news/news-item-cluster-list.mock-support'
import { createNavMock } from '@/test-helpers/next-navigation-mock'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FeedStyleProvider } from '@/lib/preferences/feed-style-context'
import { FollowedListsSection } from './followed-lists-section'
import FollowedListsPage, { generateMetadata } from './page'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'

vi.mock(import('@/lib/reader-page-size'), () => ({
  getReaderLimits: async () => ({
    ...DEFAULT_READER_LIMITS,
    empty_page_limit: 2,
    inline_page_size: 4,
    compact_page_size: 7,
  }),
}))
vi.mock(import('@/lib/api/server/hacker-news-config'), () => ({
  getHackerNewsConfig: vi.fn<VitestLooseMock>().mockResolvedValue({ references_visible: false }),
}))
vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/shared/session-suspense'), () => ({
  SessionSuspense: (({ fallback }: { fallback?: React.ReactNode }) =>
    fallback) as unknown as typeof import('@/components/shared/session-suspense').SessionSuspense,
}))
vi.mock(import('@/components/feed/feed-top-section'), () => ({
  FeedTopSection: ({ viewToggle }) => <header>{viewToggle}</header>,
}))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: async () => 'en' as const,
}))

vi.mock(import('@/components/admin/admin-moderation-button'), () => ({ default: () => <div /> }))
vi.mock(import('@/components/rss-feed-items/stepped-rss-article'), () => ({
  RssArticle: () => <article />,
}))

async function renderSection(inline = false) {
  return render(<FeedStyleProvider>{await FollowedListsSection({ inline })}</FeedStyleProvider>)
}

describe('News Lists continuation', () => {
  afterEach(() => {
    get.mockReset()
    createNavMock().reset()
    setClusterMockViewerId(null)
  })

  it('offers continuation without claiming the feed is empty at the configured bound', async () => {
    get.mockResolvedValueOnce(listsPage([], 'a')).mockResolvedValueOnce(listsPage([], 'b'))
    expect((await generateMetadata()).title).toBeTruthy()
    const shell = render(
      <FeedStyleProvider>
        {await FollowedListsPage({ searchParams: Promise.resolve({}) })}
      </FeedStyleProvider>,
    )
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByTestId('feed-view-toggle-trigger')).toBeInTheDocument()
    expect(shell.container.querySelector('[aria-hidden]')).toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
    shell.unmount()
    const { container } = await renderSection()
    expect(get).toHaveBeenCalledTimes(2)
    expect(get).toHaveBeenLastCalledWith('/api/v1/lists/feed', {
      searchParams: { after: 'a', limit: 7 },
    })
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
    expect(container.textContent).not.toContain('No items yet')
  })

  it('shows the hydrated post with its read state and list attribution', async () => {
    setClusterMockViewerId('reader')
    const page = listsPage(['discussion'])
    page.bookmarks = { discussion: { read: true } }
    get.mockResolvedValueOnce(page)
    await renderSection()
    expect(screen.getByRole('link', { name: 'Weekend' })).toHaveAttribute('href', '/list/list-1')
    expect(screen.getByRole('link', { name: 'discussion' })).toBeVisible()
    expect(screen.getByTestId('post-card-root')).toHaveAttribute('data-read', 'true')
  })

  it.each(['discussion', 'review'] as const)(
    'links a comment under its %s after hidden items',
    async root => {
      const hidden = listsPage(['article', 'post'], 'next')
      hidden.bookmarks = { article: { hide: true }, post: { hide: true } }
      const next = listsPage(['reply'])
      next.posts.reply!.post_type = 'comment'
      next.posts.reply!.root_post_id = 'root'
      next.posts.reply!.root_post_type = root
      get.mockResolvedValueOnce(hidden).mockResolvedValueOnce(next)
      await renderSection()
      expect(screen.getByRole('link', { name: 'Weekend' })).toBeVisible()
      expect(screen.getByRole('link', { name: 'reply' })).toHaveAttribute(
        'href',
        `/${root}/root/comment/reply`,
      )
      expect(screen.getByRole('link', { name: '0 comments' })).toHaveAttribute(
        'href',
        `/${root}/root/comment/reply`,
      )
    },
  )

  it('opens an article over the Lists tab so closing it returns here', async () => {
    createNavMock().setPathname('/feed/news/lists')
    setClusterMockViewerId('reader')
    const page = listsPage(['article'])
    page.bookmarks = { article: { read: true } }
    get.mockResolvedValueOnce(page)
    await renderSection()
    expect(screen.getByRole('link', { name: 'Show more' })).toHaveAttribute(
      'href',
      '/feed/news/lists?rss_item=article',
    )
    expect(screen.getByRole('link', { name: 'Weekend' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Mark unread' }).closest('a')).toBeNull()
  })

  it('uses the inline page size and displays the full article body', async () => {
    const page = listsPage(['article'])
    page.rss_feed_item_content_html = { article: '<p>Full text</p>' }
    get.mockResolvedValueOnce(page)
    await renderSection(true)
    expect(get).toHaveBeenCalledWith('/api/v1/lists/feed', {
      searchParams: { after: undefined, limit: 4 },
    })
    expect(screen.getByText('Full text')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Show more' })).toBeNull()
  })

  it('shows an empty state when the initial feed is finished', async () => {
    get.mockResolvedValueOnce(listsPage([]))
    await renderSection()
    expect(screen.getByRole('heading', { name: 'No items yet' })).toBeVisible()
    expect(
      screen.getByText('Search for a public list and follow it to see its new items here'),
    ).toBeVisible()
    expect(screen.queryByText('End of list')).toBeNull()
  })
})
