import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  mockPostCardUser,
  resetPostCardRenderingDoubles,
} from '@/test-helpers/components/posts/post-card-rendering.mock-support'
import { basePost } from '@/test-helpers/components/posts/post-detail-rendering-fixture'
import { PostCard } from '../post-card'
import type { User } from '@/types/user'

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({
        currentUser: mockPostCardUser.current
          ? ({ ...mockPostCardUser.current, roles: mockPostCardUser.current.roles ?? [] } as User)
          : null,
        isAuthenticated: mockPostCardUser.current !== null,
        logout: vi.fn<() => Promise<void>>(),
        setUser: vi.fn<(user: typeof mockPostCardUser.current) => void>(),
      }),
      useOptionalAuth: () => null,
    }) as unknown as typeof import('@/lib/auth/context'),
)

describe('PostCard pending clearance notice', () => {
  beforeEach(() => {
    resetPostCardRenderingDoubles()
  })

  it.each(['pending', 'in_review'] as const)(
    'shows the pending-review notice alongside the excerpt to the author when clearance_status is %s',
    status => {
      mockPostCardUser.current = { account_type: null, id: 'user-1', roles: [] } as User
      render(
        <PostCard
          post={{
            ...basePost,
            created_by_id: 'user-1',
            markdown: 'Pending post body text.',
            clearance_status: status,
          }}
          html='<p>Pending HTML excerpt</p>'
        />,
      )

      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(screen.getByText('Pending review')).toBeInTheDocument()
      expect(
        screen.getByText('This post is pending review. Only you can see it until it is approved.'),
      ).toBeInTheDocument()
      expect(screen.getByText('Pending HTML excerpt')).toBeInTheDocument()
    },
  )

  it('shows the pending-review notice alongside a plain-text excerpt when html is omitted', () => {
    mockPostCardUser.current = { account_type: null, id: 'user-1', roles: [] } as User
    render(
      <PostCard
        post={{
          ...basePost,
          created_by_id: 'user-1',
          markdown: 'Pending plain text body.',
          clearance_status: 'pending',
        }}
      />,
    )

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Pending review')).toBeInTheDocument()
    expect(screen.getByText(/Pending plain text body/)).toBeInTheDocument()
  })

  it('does not show the pending-review notice to the author when the post is approved', () => {
    mockPostCardUser.current = { account_type: null, id: 'user-1', roles: [] } as User
    render(
      <PostCard
        post={{
          ...basePost,
          created_by_id: 'user-1',
          clearance_status: 'approved',
        }}
      />,
    )

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('Pending review')).toBeNull()
  })

  it('does not show the pending-review notice to other users, staff, or anonymous viewers', () => {
    mockPostCardUser.current = { account_type: null, id: 'other-user', roles: [] } as User
    const { rerender } = render(
      <PostCard
        post={{
          ...basePost,
          created_by_id: 'user-1',
          clearance_status: 'pending',
        }}
      />,
    )
    expect(screen.queryByRole('alert')).toBeNull()

    mockPostCardUser.current = { account_type: null, id: 'mod-1', roles: ['moderator'] } as User
    rerender(
      <PostCard
        post={{
          ...basePost,
          created_by_id: 'user-1',
          clearance_status: 'pending',
        }}
      />,
    )
    expect(screen.queryByRole('alert')).toBeNull()

    // Null-safety guard: anonymous post (created_by_id: null) + logged-out viewer (currentUserId: null).
    mockPostCardUser.current = null
    rerender(
      <PostCard
        post={{
          ...basePost,
          created_by_id: null,
          clearance_status: 'pending',
        }}
      />,
    )
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
