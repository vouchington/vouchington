import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import '@/test-helpers/components/news/card-menu-mocks.mock-support'
import { getPaginatedPage } from '@/lib/api/client'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { listsPage } from '@/test-helpers/app/lists-feed'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { projectListItems } from '@/lib/view-models/list-cards'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ListItemsAccumulator } from './list-items-accumulator'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client'), () => ({ getPaginatedPage: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/client/bookmarks'), () => ({
  bookmarkEntity: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
  unbookmarkEntity: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
}))
vi.mock(import('@/lib/auth/context'), () => {
  const auth = () => ({ currentUser: { id: 'user-1' }, isAuthenticated: true })
  return { useAuth: auth, useOptionalAuth: auth } as unknown as typeof import('@/lib/auth/context')
})
vi.mock(import('@/lib/preferences/use-feed-style'), () => ({
  useFeedStyle: () => ({ feedStyle: 'summary' as const, setFeedStyle: vi.fn<() => void>() }),
}))
vi.mock(import('@/components/admin/admin-moderation-button'), () => ({ default: () => <div /> }))
vi.mock(import('@/components/rss-feed-items/stepped-rss-article'), () => ({
  RssArticle: () => <article />,
}))

describe('ListItemsAccumulator', () => {
  it('keeps Hide reversible for both articles and posts on the initial and appended pages', async () => {
    const first = listsPage(['article one', 'post one'], 'next')
    first.bookmarks = { 'article one': { hide: true }, 'post one': { hide: true } }
    const next = listsPage(['article two', 'post two'])
    next.bookmarks = { 'article two': { hide: true }, 'post two': { hide: true } }
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(next)
    render(
      <ListItemsAccumulator
        activeTab='all'
        initialData={projectListItems(first, () => 'Weekend')}
        listId='list-1'
        listName='Weekend'
        inline={false}
        limit={2}
        unread={false}
      >
        {null}
      </ListItemsAccumulator>,
    )
    expect(screen.getAllByRole('button', { name: 'Unhide', pressed: true })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('post two')).toBeVisible()
    const controls = screen.getAllByRole('button', { name: 'Unhide', pressed: true })
    expect(controls).toHaveLength(4)
    for (const button of controls) fireEvent.click(button)
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Hide', pressed: false })).toHaveLength(4),
    )
    for (const button of controls) fireEvent.click(button)
    await waitFor(() => expect(bookmarkEntity).toHaveBeenCalledTimes(4))
    expect(unbookmarkEntity).toHaveBeenCalledTimes(4)
    expect(screen.getAllByRole('button', { name: 'Unhide', pressed: true })).toHaveLength(4)
  })
})
