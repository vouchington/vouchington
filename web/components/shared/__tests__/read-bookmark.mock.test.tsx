import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/components/news/card-menu-mocks.mock-support'
import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import {
  mockBookmarkEntity,
  mockToastError,
  mockUnbookmarkEntity,
} from '@/test-helpers/components/shared/entity-bookmark-button.mock-support'
import { makeRssFeedItem } from '@/test-helpers/api-responses'
import { ListItemRow } from '@/components/lists/list-item-row'
import { NewsItemCard } from '@/components/feed/news-item-card'
import { OpenedReadBookmark } from '../read-bookmark'
import { UnreadFilter } from '../unread-filter'
import { AuthContext } from '@/lib/auth/context'
import { toClientAuthUser } from '@/lib/auth/client-auth-user'
import { Navigation } from '@/components/rss-feed-items/rss-item-navigation-context'
import { RssFeedItemModalShell } from '@/components/rss-feed-items/rss-feed-item-modal-shell'
import { PostDetailInEnglish } from '@/test-helpers/components/posts/post-detail-in-english'
import { basePost } from '@/test-helpers/components/posts/post-detail-rendering-fixture'

const nav = createNavMock()
vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/components/shared/entity-bookmark-button'), () => ({
  EntityBookmarkButton: () => <span hidden />,
}))
vi.mock(import('@/components/posts/post-image-lightbox'), () => ({
  PostImageLightbox: () => <span hidden />,
}))
vi.mock(import('@/components/posts/post-detail-overflow-menu'), () => ({
  PostDetailOverflowMenu: () => <span hidden />,
}))
vi.mock(import('@/components/feed/news-item-card-header'), () => ({
  NewsItemCardHeader: () => <header />,
}))

const viewer = {
  currentUser: { id: 'reader', roles: [], account_type: null },
  isAuthenticated: true,
}

describe('read bookmarks', () => {
  beforeEach(() => {
    nav.reset()
    vi.clearAllMocks()
  })

  it.each([
    ['card', 0],
    ['list row', 1],
  ] as const)('keeps focus in the %s when all copies lose Mark unread', async (_, index) => {
    mockBookmarkEntity.mockResolvedValue({})
    mockUnbookmarkEntity.mockResolvedValue({})
    render(
      <AuthContext value={viewer}>
        <NewsItemCard item={makeRssFeedItem({ id: 'article' })} />
        <ListItemRow
          item={{
            __entity_type: 'list_item',
            id: 'row',
            list_id: 'list',
            item_type: 'rss_feed_item',
            entity_id: 'article',
            order_index: 0,
            created_at: '2025-01-01T00:00:00Z',
            media_type: 'article',
            entity_label: 'Saved article',
          }}
        />
        <OpenedReadBookmark
          type='rss_feed_item'
          id='article'
          initialRead={false}
        />
      </AuthContext>,
    )
    const buttons = await screen.findAllByRole('button', { name: 'Mark unread' })
    expect(buttons).toHaveLength(3)
    expect(mockBookmarkEntity).toHaveBeenCalledExactlyOnceWith('rss_feed_item', 'article', 'read')
    const button = buttons[index]!
    const container = button.closest('[data-read-focus]')
    button.focus()
    fireEvent.click(button)
    await waitFor(() =>
      expect(screen.queryAllByRole('button', { name: 'Mark unread' })).toHaveLength(0),
    )
    await waitFor(() => expect(container).toHaveFocus())
    expect(mockUnbookmarkEntity).toHaveBeenCalledExactlyOnceWith('rss_feed_item', 'article', 'read')
  })

  it.each(['post', 'rss_feed_item'] as const)(
    'returns focus to the %s detail after Mark unread',
    async type => {
      mockUnbookmarkEntity.mockResolvedValue({})
      render(
        <AuthContext value={viewer}>
          {type === 'post' ? (
            <PostDetailInEnglish
              post={basePost}
              html='<p>Post</p>'
              initialRead
            />
          ) : (
            <Navigation value={{ push: nav.push }}>
              <RssFeedItemModalShell
                currentItemId='article'
                closeUrl='/'
                title='Article'
                actions={
                  <OpenedReadBookmark
                    type={type}
                    id='article'
                    initialRead
                  />
                }
              >
                Article content
              </RssFeedItemModalShell>
            </Navigation>
          )}
        </AuthContext>,
      )
      const button = screen.getByRole('button', { name: 'Mark unread' })
      const detail = button.closest('[data-read-focus]')
      button.focus()
      fireEvent.click(button)
      await waitFor(() => expect(button).not.toBeInTheDocument())
      await waitFor(() => expect(detail).toHaveFocus())
    },
  )

  it.each(['post', 'rss_feed_item'] as const)('skips %s writes during suspension', type => {
    const currentUser = toClientAuthUser({
      ...viewer.currentUser,
      suspended_at: '2026-01-01T00:00:00Z',
      suspended_reason: 'Private reason',
    })
    expect(currentUser).not.toHaveProperty('suspended_reason')
    render(
      <AuthContext value={{ ...viewer, currentUser }}>
        <OpenedReadBookmark
          type={type}
          id='item'
          initialRead={false}
        />
      </AuthContext>,
    )
    expect(mockBookmarkEntity).not.toHaveBeenCalled()
    expect(mockToastError).not.toHaveBeenCalled()
  })

  it('places Mark unread in a news card footer action row, and only there', () => {
    render(
      <AuthContext value={viewer}>
        <NewsItemCard
          item={makeRssFeedItem({ id: 'article' })}
          initialRead
          footer={(_href, readAction) => <div data-testid='action-row'>{readAction}</div>}
        />
      </AuthContext>,
    )
    expect(screen.getByRole('button', { name: 'Mark unread' })).toBe(
      within(screen.getByTestId('action-row')).getByRole('button', { name: 'Mark unread' }),
    )
  })

  it('keeps Mark unread on a read news card that has no footer', () => {
    render(
      <AuthContext value={viewer}>
        <NewsItemCard
          item={makeRssFeedItem({ id: 'article' })}
          initialRead
        />
      </AuthContext>,
    )
    expect(screen.getByRole('button', { name: 'Mark unread' })).toBeVisible()
  })

  it.each([
    ['q=books&after=old', '?q=books&unread=1'],
    ['unread=1&after=old', '?'],
  ])('resets the cursor when toggling %s', (query, href) => {
    nav.setSearchParams(query)
    render(
      <AuthContext value={viewer}>
        <UnreadFilter />
      </AuthContext>,
    )
    fireEvent.click(screen.getByRole('checkbox'))
    expect(nav.push).toHaveBeenLastCalledWith(href, { scroll: false })
  })
})
