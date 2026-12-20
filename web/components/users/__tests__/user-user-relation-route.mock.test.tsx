import { Suspense } from 'react'
import { renderProfileUserList } from '../render-profile-user-list'
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { RelationManagementActionConfig } from '../relation-management-action'
import { UserUserRelationRoute } from '../user-user-relation-route'

const {
  mockCanView,
  mockGetCurrentUser,
  mockGetUserUsersCollection,
  mockGetOwnerRelationAction,
  mockNotFound,
  mockUserList,
} = vi.hoisted(() => ({
  mockCanView: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetUserUsersCollection: vi.fn<VitestLooseMock>(),
  mockGetOwnerRelationAction: vi.fn<VitestLooseMock>(),
  mockNotFound: vi.fn<VitestLooseMock>(() => {
    throw new Error('notFound')
  }),
  mockUserList: vi.fn<VitestLooseMock>(() => <div>User list</div>),
}))

vi.mock(
  import('next/navigation'),
  () => ({ notFound: mockNotFound }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/server'), () => ({
  canViewUserFollowList: mockCanView,
  getUserUsersCollection: mockGetUserUsersCollection,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(import('../user-relation-owner-action'), () => ({
  getOwnerRelationAction: mockGetOwnerRelationAction,
}))
vi.mock(
  import('../paginated-user-list'),
  () =>
    ({
      PaginatedUserList: mockUserList,
    }) as unknown as typeof import('../paginated-user-list'),
)

const relationAction: RelationManagementActionConfig = {
  entityType: 'user',
  predicate: 'mute',
  activeLabel: 'extracted.userProfileCollections.usersRssFeeds.muted_2346f214',
  inactiveLabel: 'extracted.userProfileCollections.usersRssFeeds.mute_8dd6857b',
  errorLabel: 'extracted.userProfileCollections.usersRssFeeds.mutedUser_a41ce167',
}

describe('UserUserRelationRoute', () => {
  it.each([
    'following',
    'followers',
    'blocked',
    'muted',
    'subscribed-posts',
    'dismissed-recommendations',
  ] as const)('limits %s and forwards the cursor, viewer and actions', async listType => {
    mockGetUserUsersCollection.mockClear()
    mockUserList.mockClear()
    mockGetUserUsersCollection.mockResolvedValue({
      results: [{ id: 'user-1' }],
      page_info: { end_cursor: 'next', has_next_page: true },
      muted: { 'user-1': true },
    })
    mockGetOwnerRelationAction.mockResolvedValue({ predicate: 'mute' })
    mockGetCurrentUser.mockResolvedValue({ id: 'current-user-1' })

    const result = await UserUserRelationRoute({
      idOrUsername: 'user/name',
      listType,
      emptyTitle: 'No muted users',
      emptyDescription: 'You have not muted anyone.',
      relationAction,
    })

    render(result)

    expect(mockGetUserUsersCollection).toHaveBeenCalledExactlyOnceWith('user/name', listType, {
      limit: 25,
    })
    expect(mockUserList).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: `/api/v1/users/user%2Fname/users/${listType}`,
        initialData: {
          results: [{ id: 'user-1' }],
          muted: { 'user-1': true },
          page_info: { end_cursor: 'next', has_next_page: true },
        },
        emptyTitle: 'No muted users',
        emptyDescription: 'You have not muted anyone.',
        relationAction: { predicate: 'mute' },
        currentUserId: 'current-user-1',
      }),
      undefined,
    )
  })

  describe.each(['followers', 'following'] as const)('profile %s', listType => {
    const props = {
      idOrUsername: 'alice',
      listType,
      emptyTitle: 'No users',
      emptyDescription: 'No users yet.',
    }

    it('defers rows until after the signed-in viewer passes the access check', async () => {
      mockGetCurrentUser.mockResolvedValue({ id: 'viewer' })
      mockCanView.mockReset().mockResolvedValue(true)
      mockGetUserUsersCollection.mockClear()

      const list = await renderProfileUserList(props)

      expect(mockCanView).toHaveBeenCalledExactlyOnceWith('alice', listType)
      expect(mockGetUserUsersCollection).not.toHaveBeenCalled()
      expect(list.type).toBe(Suspense)
      expect(list.props.children.type).toBe(UserUserRelationRoute)
      expect(list.props.children.props).toMatchObject(props)
    })

    it('returns a 404 before loading hidden rows', async () => {
      mockGetCurrentUser.mockResolvedValue({ id: 'viewer' })
      mockCanView.mockReset().mockResolvedValue(false)
      mockGetUserUsersCollection.mockClear()

      await expect(renderProfileUserList(props)).rejects.toThrow('notFound')
      expect(mockCanView).toHaveBeenCalledExactlyOnceWith('alice', listType)
      expect(mockGetUserUsersCollection).not.toHaveBeenCalled()
    })

    it('awaits the complete anonymous list without a separate access check', async () => {
      mockGetCurrentUser.mockResolvedValue(null)
      mockCanView.mockClear()
      mockGetUserUsersCollection.mockReset().mockResolvedValue({ results: [] })

      const list = await renderProfileUserList(props)

      expect(mockCanView).not.toHaveBeenCalled()
      expect(mockGetUserUsersCollection).toHaveBeenCalledExactlyOnceWith('alice', listType, {
        limit: 25,
      })
      expect(list.type).toBe(mockUserList)
    })
  })
})
