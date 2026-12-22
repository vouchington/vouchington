import '@/test-helpers/i18n/mock-json-messages'
import { RequestSection } from '@/components/shared/request-section'
import { Suspense } from 'react'
import { renderProfileUserList } from '../render-profile-user-list'
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { RelationManagementActionConfig } from '../relation-management-action'
import { UserUserRelationRoute } from '../user-user-relation-route'

const {
  mockCapture,
  mockCanView,
  mockGetCurrentUser,
  mockGetUserUsersCollection,
  mockGetOwnerRelationAction,
  mockNotFound,
  mockUserList,
} = vi.hoisted(() => ({
  mockCapture: vi.fn<VitestLooseMock>(),
  mockCanView: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetUserUsersCollection: vi.fn<VitestLooseMock>(),
  mockGetOwnerRelationAction: vi.fn<VitestLooseMock>(),
  mockNotFound: vi.fn<() => never>(() => {
    throw new Error('notFound')
  }),
  mockUserList: vi.fn<VitestLooseMock>(() => <div>User list</div>),
}))

vi.mock(import('@sentry/nextjs'), () => ({ captureException: mockCapture }))
vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  notFound: mockNotFound,
}))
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
      const pending = Promise.withResolvers<{ results: never[] }>()
      mockGetUserUsersCollection.mockReset().mockReturnValue(pending.promise)

      const list = await renderProfileUserList(props)

      expect(mockCanView).toHaveBeenCalledExactlyOnceWith('alice', listType)
      expect(mockGetUserUsersCollection).toHaveBeenCalledExactlyOnceWith('alice', listType, {
        limit: 25,
      })
      expect(list.type).toBe(Suspense)
      expect(list.props.children.type).toBe(RequestSection)
      pending.resolve({ results: [] })
      const rows = await list.props.children.props.request
      expect(rows.type).toBe(mockUserList)
      expect(mockGetUserUsersCollection).toHaveBeenCalledTimes(1)
    })

    it('reports a failed list once and renders its local alert', async () => {
      const failure = new Error('list failed')
      mockCapture.mockClear()
      mockGetCurrentUser.mockResolvedValue({ id: 'viewer' })
      mockCanView.mockResolvedValue(true)
      mockGetUserUsersCollection.mockRejectedValueOnce(failure)
      const list = await renderProfileUserList(props)
      const { getByRole } = render(await RequestSection(list.props.children.props))
      expect(getByRole('alert')).toHaveTextContent(/something went wrong/i)
      expect(mockCapture).toHaveBeenCalledExactlyOnceWith(failure, {
        tags: { context: `profile-${listType}` },
      })
    })

    it('returns a 404 before loading hidden rows', async () => {
      mockGetCurrentUser.mockResolvedValue({ id: 'viewer' })
      mockCanView.mockReset().mockResolvedValue(false)
      mockGetUserUsersCollection.mockClear()

      await expect(renderProfileUserList(props)).rejects.toThrow('notFound')
      expect(mockCanView).toHaveBeenCalledExactlyOnceWith('alice', listType)
      expect(mockGetUserUsersCollection).not.toHaveBeenCalled()
    })

    it('propagates signed-out failures without reporting them locally', async () => {
      mockGetCurrentUser.mockResolvedValue(null)
      const failure = new Error('list unavailable')
      mockCapture.mockClear()
      mockGetUserUsersCollection.mockRejectedValueOnce(failure)
      await expect(renderProfileUserList(props)).rejects.toBe(failure)
      expect(mockCapture).not.toHaveBeenCalled()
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
