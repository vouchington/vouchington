import '@/test-helpers/i18n/mock-json-messages'
import { use } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SeriesRelationships } from './series-relationships'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/api/server/experience-series'), () => ({
  getSeriesRelationships: async () => ({
    results: [
      {
        id: 'a1234567',
        title: null,
        declared_language: null,
        lingua_rs_detected_language: null,
        followed_at: '2026-10-01T00:00:00Z',
        subscribed_at: '2026-10-02T00:00:00Z',
      },
    ],
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  }),
}))
const loadPage = vi.hoisted(() =>
  vi.fn<typeof import('@/lib/api/client/experience-series').loadSeriesRelationships>(),
)
const remove = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock(import('@/lib/api/client/experience-series'), () => ({
  removeSeriesRelationship: remove,
  loadSeriesRelationships: loadPage,
}))
const { mockRequireCurrentUser, pendingList } = vi.hoisted(() => ({
  pendingList: new Promise<never>(() => {}),
  mockRequireCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: mockRequireCurrentUser,
}))
vi.mock(import('@/components/my/bookmark-page-header'), () => ({
  BookmarkPageHeader: ({ routeKey }: { routeKey: string }) => (
    <h1 data-testid='bookmark-page-header'>{routeKey}</h1>
  ),
}))
vi.mock(
  import('@/components/users/user-post-relation-route'),
  () =>
    ({
      UserPostRelationRoute: () => use(pendingList),
    }) as unknown as typeof import('@/components/users/user-post-relation-route'),
)

import MyPostsFollowingPage from './page'

const baseUser = { id: 'user-1', username: 'alice' }

describe('MyPostsFollowingPage', () => {
  beforeEach(() => {
    mockRequireCurrentUser.mockReset()
  })

  it('redirects to /login when not authenticated', async () => {
    mockRequireCurrentUser.mockRejectedValue(new Error('redirect:/login'))
    await expect(MyPostsFollowingPage()).rejects.toThrow('redirect:/login')
    expect(mockRequireCurrentUser).toHaveBeenCalled()
  })

  it('keeps the other control until both relationships have been removed', async () => {
    mockRequireCurrentUser.mockResolvedValue(baseUser)
    remove.mockResolvedValue(undefined)
    await act(async () => {
      render(await MyPostsFollowingPage())
    })
    expect(await screen.findByRole('heading', { level: 3 })).toHaveTextContent(
      'No readable experiences',
    )
    expect(screen.queryByText(/a1234567/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Unsubscribe' })).toBeNull())
    expect(remove).toHaveBeenCalledWith('a1234567', 'subscribe')
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow' }))
    await waitFor(() => expect(screen.queryByRole('article')).toBeNull())
    expect(remove).toHaveBeenCalledWith('a1234567', 'follow')
  })

  it('appends the next series page and hides Load more at the end', async () => {
    const relationship = {
      declared_language: null,
      lingua_rs_detected_language: null,
      followed_at: '2026-10-02T01:02:03Z',
      subscribed_at: null,
    }
    loadPage.mockResolvedValueOnce({
      results: [{ ...relationship, id: 'second', title: 'Older series', declared_language: 'ar' }],
      page_info: { has_next_page: false, start_cursor: 'older', end_cursor: 'older' },
    })
    render(
      <SeriesRelationships
        initialData={{
          results: [{ ...relationship, id: 'first', title: 'Latest series' }],
          page_info: { has_next_page: true, start_cursor: 'latest', end_cursor: 'next-page' },
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByRole('article', { name: '2. Older series' })).toBeVisible()
    expect(loadPage).toHaveBeenCalledWith('next-page')
    expect(screen.getByRole('article', { name: '1. Latest series' })).toBeVisible()
    const declared = screen.getByText('Older series')
    expect(declared).toHaveAttribute('lang', 'ar')
    expect(declared).toHaveAttribute('dir', 'rtl')
    const unknown = screen.getByText('Latest series')
    expect(unknown).toHaveAttribute('lang', '')
    expect(unknown).toHaveAttribute('dir', 'auto')
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('distinguishes unavailable subscriptions made in the same minute', async () => {
    remove.mockResolvedValue(undefined)
    const row = {
      title: null,
      declared_language: null,
      lingua_rs_detected_language: null,
      followed_at: null,
      subscribed_at: '2026-10-02T01:02:03Z',
    }
    render(
      <SeriesRelationships
        initialData={{
          results: [
            { ...row, id: 'first' },
            { ...row, id: 'second', subscribed_at: '2026-10-02T01:02:04Z' },
          ],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    const second = screen.getByRole('article', { name: '2. No readable experiences' })
    const fallback = within(second).getByText('No readable experiences')
    expect(fallback).not.toHaveAttribute('lang')
    expect(fallback).not.toHaveAttribute('dir')
    expect(second).toHaveTextContent('01:02:04 UTC')
    fireEvent.click(within(second).getByRole('button', { name: 'Unsubscribe' }))
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1))
    expect(remove).toHaveBeenLastCalledWith('second', 'subscribe')
    expect(screen.getByRole('article')).toHaveTextContent('01:02:03 UTC')
  })

  it('moves the focus to the row, the next row, then the end of the list', async () => {
    remove.mockResolvedValue(undefined)
    const row = {
      title: null,
      declared_language: null,
      lingua_rs_detected_language: null,
      followed_at: '2026-10-01T00:00:00Z',
      subscribed_at: null,
    }
    render(
      <SeriesRelationships
        initialData={{
          results: [
            { ...row, id: 'first', subscribed_at: '2026-10-02T00:00:00Z' },
            { ...row, id: 'second' },
          ],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    const [first, second] = screen.getAllByRole('article')

    pressByKeyboard(within(first!).getByRole('button', { name: 'Unfollow' }))
    await waitFor(() => expect(first).toHaveFocus())
    expect(within(first!).getByRole('button', { name: 'Unsubscribe' })).toBeEnabled()

    pressByKeyboard(within(first!).getByRole('button', { name: 'Unsubscribe' }))
    await waitFor(() => expect(second).toHaveFocus())

    pressByKeyboard(within(second!).getByRole('button', { name: 'Unfollow' }))
    await waitFor(() => expect(screen.getByText('End of list')).toHaveFocus())
  })

  it('moves the focus to the heading when the only loaded row goes and more pages remain', async () => {
    remove.mockResolvedValue(undefined)
    render(
      <SeriesRelationships
        initialData={{
          results: [
            {
              id: 'first',
              title: null,
              declared_language: null,
              lingua_rs_detected_language: null,
              followed_at: '2026-10-01T00:00:00Z',
              subscribed_at: null,
            },
          ],
          page_info: { has_next_page: true, start_cursor: 'first', end_cursor: 'next-page' },
        }}
      />,
    )
    pressByKeyboard(screen.getByRole('button', { name: 'Unfollow' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 2 })).toHaveFocus())
    expect(screen.getByRole('button', { name: 'Load more' })).toBeVisible()
  })

  it('shows the heading while the list is pending', async () => {
    mockRequireCurrentUser.mockResolvedValue(baseUser)
    const { container } = await act(async () => render(await MyPostsFollowingPage()))
    expect(container.querySelector('h1')).toHaveTextContent('posts/following')
    expect(container.querySelector('[data-pw="skeleton"]')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="my-posts-following-page"]')).toBeTruthy()
  })
})

/** A browser drops the focus when the pressed button is disabled, and jsdom does not. */
function pressByKeyboard(button: HTMLElement) {
  button.focus()
  fireEvent.click(button)
  button.blur()
}
