import '@/test-helpers/i18n/mock-json-messages'
import { use } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockRequireCurrentUser, pendingPosts } = vi.hoisted(() => ({
  mockRequireCurrentUser: vi.fn<VitestLooseMock>(),
  pendingPosts: new Promise<never>(() => {}),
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
      UserPostRelationRoute: () => use(pendingPosts),
    }) as unknown as typeof import('@/components/users/user-post-relation-route'),
)

import MyPostsSavedPage from './page'

const baseUser = { id: 'user-1', username: 'alice' }

describe('MyPostsSavedPage', () => {
  beforeEach(() => {
    mockRequireCurrentUser.mockReset()
  })

  it('redirects to /login when not authenticated', async () => {
    mockRequireCurrentUser.mockRejectedValue(new Error('redirect:/login'))
    await expect(MyPostsSavedPage()).rejects.toThrow('redirect:/login')
    expect(mockRequireCurrentUser).toHaveBeenCalled()
  })

  it('shows the heading while saved posts are pending', async () => {
    mockRequireCurrentUser.mockResolvedValue(baseUser)
    const { container } = render(await MyPostsSavedPage())
    expect(screen.getByTestId('bookmark-page-header')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="skeleton"]')).toBeInTheDocument()
  })

  it('renders the data-pw wrapper when authenticated', async () => {
    mockRequireCurrentUser.mockResolvedValue(baseUser)
    const { container } = render(await MyPostsSavedPage())
    expect(container.querySelector('[data-pw="my-posts-saved-page"]')).toBeTruthy()
  })
})
