import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  basePost,
  resetPostDetailRenderingMocks,
} from '@/test-helpers/components/posts/post-detail-rendering.mock-support'
import { PostDetailInEnglish as PostDetailView } from '@/test-helpers/components/posts/post-detail-in-english'

vi.mock(import('../post-detail-overflow-menu'), () => ({
  PostDetailOverflowMenu: () => <span hidden />,
}))

describe('PostDetailView pending clearance notice', () => {
  beforeEach(() => {
    resetPostDetailRenderingMocks()
  })

  it.each(['pending', 'in_review'] as const)(
    'shows the pending-review notice alongside the body to the author when clearance_status is %s',
    status => {
      render(
        <PostDetailView
          post={{ ...basePost, clearance_status: status }}
          html='<p>Author visible body</p>'
          isOwner
          currentUserId='user-1'
        />,
      )

      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(screen.getByText('Pending review')).toBeInTheDocument()
      expect(
        screen.getByText('This post is pending review. Only you can see it until it is approved.'),
      ).toBeInTheDocument()
      expect(screen.getByText('Author visible body')).toBeInTheDocument()
    },
  )

  it('does not show the pending-review notice to the author when the post is approved', () => {
    render(
      <PostDetailView
        post={{ ...basePost, clearance_status: 'approved' }}
        html='<p>Approved body</p>'
        isOwner
        currentUserId='user-1'
      />,
    )

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('Pending review')).toBeNull()
  })

  it('does not show the pending-review notice to non-owner viewers or staff', () => {
    const { rerender } = render(
      <PostDetailView
        post={{ ...basePost, clearance_status: 'pending' }}
        html='<p>Pending body</p>'
        isOwner={false}
        currentUserId={null}
      />,
    )

    expect(screen.queryByRole('alert')).toBeNull()

    rerender(
      <PostDetailView
        post={{ ...basePost, clearance_status: 'pending' }}
        html='<p>Pending body</p>'
        isOwner={false}
        isModerator
        currentUserId='mod-1'
      />,
    )

    expect(screen.queryByRole('alert')).toBeNull()
  })
})
