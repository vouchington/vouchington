import '@/test-helpers/i18n/mock-json-messages'
import { use } from 'react'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
  import('@/components/users/user-relation-route-pages'),
  () =>
    ({
      UserUserRelationRoute: () => use(pendingList),
    }) as unknown as typeof import('@/components/users/user-relation-route-pages'),
)

import MyUsersSubscribedPostsPage from './page'

const baseUser = { id: 'user-1', username: 'alice' }

describe('MyUsersSubscribedPostsPage', () => {
  beforeEach(() => {
    mockRequireCurrentUser.mockReset()
  })

  it('redirects to /login when not authenticated', async () => {
    mockRequireCurrentUser.mockRejectedValue(new Error('redirect:/login'))
    await expect(MyUsersSubscribedPostsPage()).rejects.toThrow('redirect:/login')
    expect(mockRequireCurrentUser).toHaveBeenCalled()
  })

  it('shows the heading while the list is pending', async () => {
    mockRequireCurrentUser.mockResolvedValue(baseUser)
    const { container } = render(await MyUsersSubscribedPostsPage())
    expect(container.querySelector('h1')).toHaveTextContent('users/subscribed-posts')
    expect(container.querySelector('[data-pw="skeleton"]')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="my-users-subscribed-posts-page"]')).toBeTruthy()
  })
})
