import '@/test-helpers/i18n/mock-json-messages'
import { get } from '@/test-helpers/lib/api/followed-feed-requests'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FollowedListsSection } from './followed-lists-section'
import { AuthContext } from '@/lib/auth/context'
import FollowedListsPage, { generateMetadata } from './page'

vi.mock(import('@/components/rss-feed-items/rss-feed-item-modal'), () => ({
  RssFeedItemModal: (() =>
    null) as unknown as typeof import('@/components/rss-feed-items/rss-feed-item-modal').RssFeedItemModal,
}))
vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/shared/session-suspense'), () => ({
  SessionSuspense: (({ fallback }: { fallback?: React.ReactNode }) =>
    fallback) as unknown as typeof import('@/components/shared/session-suspense').SessionSuspense,
}))
vi.mock(import('@/components/feed/feed-top-section'), () => ({ FeedTopSection: () => <header /> }))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: async () => 'en' as const,
}))

describe('News Lists continuation', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    get.mockReset()
  })

  it('offers continuation without claiming the feed is empty at the configured bound', async () => {
    vi.stubEnv('READER_EMPTY_PAGE_LIMIT', '2')
    get
      .mockResolvedValueOnce({ results: [], page_info: { has_next_page: true, end_cursor: 'a' } })
      .mockResolvedValueOnce({ results: [], page_info: { has_next_page: true, end_cursor: 'b' } })
    expect((await generateMetadata()).title).toBeTruthy()
    const shell = render(await FollowedListsPage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(shell.container.querySelector('[aria-hidden]')).toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
    shell.unmount()
    const { container } = render(await FollowedListsSection())
    expect(get).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
    expect(container.textContent).not.toContain('No items yet')
  })

  it('shows the first visible article with list attribution', async () => {
    get.mockResolvedValueOnce({
      results: [{ id: 'i' }],
      list_items: {
        i: {
          list_id: 'l',
          list_name: 'Weekend',
          path: '/post/p',
          item_type: 'post',
          entity_id: 'p',
          entity_label: 'Article',
          created_at: '2026-01-01T00:00:00Z',
          is_read: true,
        },
      },
      page_info: { has_next_page: false, end_cursor: null },
    })
    const currentUser = { id: 'reader', roles: [], account_type: null }
    render(
      <AuthContext value={{ currentUser, isAuthenticated: true }}>
        {await FollowedListsSection()}
      </AuthContext>,
    )
    expect(get).toHaveBeenCalledWith('/api/v1/lists/feed', { searchParams: { after: undefined } })
    expect(screen.getByRole('link', { name: 'Article' })).toHaveAttribute('href', '/post/p')
    expect(screen.getByRole('button', { name: 'Mark unread' }).closest('a')).toBeNull()
    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual([
      'Weekend',
      'Article',
    ])
  })

  it('opens an article over the Lists tab so closing it returns here', async () => {
    get.mockResolvedValueOnce({
      results: [{ id: 'i' }],
      list_items: {
        i: {
          list_id: 'l',
          list_name: 'Weekend',
          path: '/news?rss_item=a',
          item_type: 'rss_feed_item',
          entity_id: 'a',
          entity_label: 'Article',
          created_at: '2026-01-01T00:00:00Z',
        },
      },
      page_info: { has_next_page: false, end_cursor: null },
    })

    render(await FollowedListsSection())

    expect(screen.getByRole('link', { name: 'Article' })).toHaveAttribute(
      'href',
      '/feed/news/lists?rss_item=a',
    )
  })

  it('shows an empty state when the initial feed is finished', async () => {
    get.mockResolvedValueOnce({
      results: [],
      page_info: { has_next_page: false, end_cursor: null },
    })

    render(await FollowedListsSection())

    expect(screen.getByRole('heading', { name: 'No items yet' })).toBeVisible()
    expect(
      screen.getByText('Search for a public list and follow it to see its new items here'),
    ).toBeVisible()
    expect(screen.queryByText('End of list')).toBeNull()
  })
})
