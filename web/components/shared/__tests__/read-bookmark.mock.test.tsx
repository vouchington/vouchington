import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/components/news/card-menu-mocks.mock-support'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import {
  mockBookmarkEntity,
  mockUnbookmarkEntity,
} from '@/test-helpers/components/shared/entity-bookmark-button.mock-support'
import { OpenedReadBookmark, MarkUnreadButton } from '../read-bookmark'
import { UnreadFilter } from '../unread-filter'
import { useReadBookmark } from '../use-read-bookmark'
import { AuthContext } from '@/lib/auth/context'
import { NewsItemCard } from '@/components/feed/news-item-card'
import { makeRssFeedItem } from '@/test-helpers/api-responses'

const nav = createNavMock()
vi.mock(import('next/navigation'), () => navMockModule)

const viewer = {
  currentUser: { id: 'reader', roles: [], account_type: null },
  isAuthenticated: true,
}

function ListCopy() {
  const { read, setRead } = useReadBookmark('post', 'post-a', false)
  return (
    <MarkUnreadButton
      read={read}
      onClear={() => setRead(false)}
    />
  )
}

describe('read bookmarks', () => {
  beforeEach(() => nav.reset())

  it('synchronizes the open item with its list and lets the reader undo it', async () => {
    mockBookmarkEntity.mockResolvedValue({})
    mockUnbookmarkEntity.mockResolvedValue({})
    render(
      <AuthContext value={viewer}>
        <ListCopy />
        <OpenedReadBookmark
          type='post'
          id='post-a'
          initialRead={false}
        />
      </AuthContext>,
    )
    const buttons = await screen.findAllByRole('button', { name: 'Mark unread' })
    expect(buttons).toHaveLength(2)
    expect(mockBookmarkEntity).toHaveBeenCalledExactlyOnceWith('post', 'post-a', 'read')
    fireEvent.click(buttons[0]!)
    await waitFor(() => expect(screen.queryAllByRole('button')).toHaveLength(0))
    expect(mockUnbookmarkEntity).toHaveBeenCalledExactlyOnceWith('post', 'post-a', 'read')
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
    ['unread=1&after=old', ''],
  ])('resets the cursor when toggling %s', (query, suffix) => {
    nav.setSearchParams(query)
    render(
      <AuthContext value={viewer}>
        <UnreadFilter />
      </AuthContext>,
    )
    fireEvent.click(screen.getByRole('checkbox'))
    expect(nav.push).toHaveBeenLastCalledWith(window.location.pathname + suffix, { scroll: false })
  })
})
