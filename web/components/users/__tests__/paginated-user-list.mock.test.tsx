import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { EntityBookmarkButtonProps } from '@/components/shared/entity-bookmark-button'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { PaginatedUserList } from '../paginated-user-list'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client'), () => ({
  getPaginatedPage: vi.fn<VitestLooseMock>().mockResolvedValue({
    results: [
      { account_type: null, id: 'user-b', username: 'bob' },
      { account_type: null, id: 'user-c', username: 'carol' },
    ],
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  }),
}))
vi.mock(import('@/components/shared/entity-bookmark-button'), () => ({
  EntityBookmarkButton: ({ entityId, onChange }: EntityBookmarkButtonProps) => (
    <button
      type='button'
      onClick={() => onChange?.(false)}
    >
      Unmute {entityId}
    </button>
  ),
}))

describe('PaginatedUserList', () => {
  it('removes only the unmuted user from a continuation page', async () => {
    render(
      <PaginatedUserList
        initialData={{
          results: [{ account_type: null, id: 'user-a', username: 'alice' }],
          page_info: { has_next_page: true, start_cursor: 'start', end_cursor: 'next' },
        }}
        endpoint='/api/v1/users/me/users/muted'
        emptyTitle='No muted users'
        emptyDescription='You have not muted anyone.'
        relationAction={{
          entityType: 'user',
          predicate: 'mute',
          activeLabel: 'extracted.userProfileCollections.usersRssFeeds.muted_2346f214',
          inactiveLabel: 'extracted.userProfileCollections.usersRssFeeds.mute_8dd6857b',
          errorLabel: 'extracted.userProfileCollections.usersRssFeeds.mutedUser_a41ce167',
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Unmute user-b' }))
    expect(screen.queryByText('@bob')).toBeNull()
    expect(screen.getByText('@alice')).toBeVisible()
    expect(screen.getByText('@carol')).toBeVisible()
  })
})
