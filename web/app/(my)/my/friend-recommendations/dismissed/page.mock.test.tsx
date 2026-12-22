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
vi.mock(
  import('@/components/users/user-relation-route-pages'),
  () =>
    ({
      UserUserRelationRoute: () => use(pendingList),
    }) as unknown as typeof import('@/components/users/user-relation-route-pages'),
)

import FindFriendsDismissedPage from './page'

const baseUser = { id: 'user-1', username: 'alice' }

describe('FindFriendsDismissedPage', () => {
  beforeEach(() => {
    mockRequireCurrentUser.mockReset()
  })

  it('redirects to /login when not authenticated', async () => {
    mockRequireCurrentUser.mockRejectedValue(new Error('redirect:/login'))
    await expect(FindFriendsDismissedPage()).rejects.toThrow('redirect:/login')
    expect(mockRequireCurrentUser).toHaveBeenCalled()
  })

  it('shows the page while the list is pending', async () => {
    mockRequireCurrentUser.mockResolvedValue(baseUser)
    const { container } = render(await FindFriendsDismissedPage())
    expect(container.querySelector('[data-pw="skeleton"]')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="find-friends-dismissed-page"]')).toBeTruthy()
  })
})
