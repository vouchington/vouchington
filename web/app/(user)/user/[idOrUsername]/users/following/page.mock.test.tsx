import { UserUserRelationRoute } from '@/components/users/user-user-relation-route'
import { Suspense } from 'react'
import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import UserFollowingUsersRoute from './page'

const { mockGetCurrentUser, mockGetUserUsersCollection, mockUserList } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetUserUsersCollection: vi.fn<VitestLooseMock>(),
  mockUserList: vi.fn<VitestLooseMock>(({ currentUserId }: { currentUserId?: string }) => (
    <div data-testid='user-list'>{currentUserId ?? 'anonymous'}</div>
  )),
}))

vi.mock(
  import('next/navigation'),
  () => ({ notFound: vi.fn<VitestLooseMock>() }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/server'), () => ({
  canViewUserFollowList: async () => true,
  getUserUsersCollection: mockGetUserUsersCollection,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>(() => ({ robots: { index: false } })),
}))
vi.mock(
  import('@/components/users/user-list'),
  () =>
    ({
      UserList: mockUserList,
    }) as unknown as typeof import('@/components/users/user-list'),
)

describe('UserFollowingUsersRoute', () => {
  it('renders the following page, passing the viewer to the list', async () => {
    mockGetUserUsersCollection.mockResolvedValue({
      results: [{ id: 'user-2', username: 'bob', account_type: null }],
      page_info: { end_cursor: null, has_next_page: false },
    })
    mockGetCurrentUser.mockResolvedValue({ id: 'current-user-1' })

    const result = await UserFollowingUsersRoute({
      params: Promise.resolve({ idOrUsername: 'alice' }),
    })

    const [heading, boundary] = result.props.children
    render(heading)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Following Users')
    expect(boundary.type).toBe(Suspense)
    expect(mockGetUserUsersCollection).not.toHaveBeenCalled()
    const rows = boundary.props.children
    expect(rows.type).toBe(UserUserRelationRoute)
    render(await UserUserRelationRoute(rows.props))
    expect(mockGetUserUsersCollection).toHaveBeenCalledWith('alice', 'following', { limit: 25 })
    expect(screen.getByTestId('user-list')).toHaveTextContent('current-user-1')
  })

  it('streams the list for its owner', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', username: 'Alice' })
    mockGetUserUsersCollection.mockClear()
    const result = await UserFollowingUsersRoute({
      params: Promise.resolve({ idOrUsername: 'alice' }),
    })
    expect(mockGetUserUsersCollection).not.toHaveBeenCalled()
    expect(result.props.children[1].type).toBe(Suspense)
  })
})
