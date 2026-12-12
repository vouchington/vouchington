import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/api/server/experience-series'), () => ({
  getSeriesRelationships: async () => ({
    results: [
      {
        id: 'a1234567',
        title: null,
        followed_at: '2026-10-01T00:00:00Z',
        subscribed_at: '2026-10-02T00:00:00Z',
      },
    ],
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  }),
}))
const remove = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock(import('@/lib/api/client/experience-series'), () => ({
  removeSeriesRelationship: remove,
  loadSeriesRelationships: vi.fn<VitestLooseMock>(),
}))
const { mockRequireCurrentUser } = vi.hoisted(() => ({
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
  import('@/components/users/user-relation-route-pages'),
  () =>
    ({
      UserPostRelationRoute: () => <div />,
    }) as unknown as typeof import('@/components/users/user-relation-route-pages'),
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
    render(await MyPostsFollowingPage())
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('No readable experiences')
    expect(screen.queryByText(/a1234567/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Unsubscribe' })).toBeNull())
    expect(remove).toHaveBeenCalledWith('a1234567', 'subscribe')
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow' }))
    await waitFor(() => expect(screen.queryByRole('article')).toBeNull())
    expect(remove).toHaveBeenCalledWith('a1234567', 'follow')
  })

  it('renders data-pw wrapper when authenticated', async () => {
    mockRequireCurrentUser.mockResolvedValue(baseUser)
    const { container } = render(await MyPostsFollowingPage())
    expect(container.querySelector('[data-pw="my-posts-following-page"]')).toBeTruthy()
  })
})
