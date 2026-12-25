import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  basePost,
  mockPostDetailUser,
  resetPostDetailRenderingMocks,
} from '@/test-helpers/components/posts/post-detail-rendering.mock-support'
import { hasPostOverflowActions } from '../post-detail-overflow-guard'
import { PostDetailInEnglish as PostDetailView } from '@/test-helpers/components/posts/post-detail-in-english'

vi.mock(import('../post-detail-overflow-menu'), () => ({
  PostDetailOverflowMenu: () => <span hidden />,
}))

describe('PostDetailView community review state', () => {
  beforeEach(() => {
    resetPostDetailRenderingMocks()
    mockPostDetailUser.mockReturnValue({ id: 'user-1', roles: [] } as never)
  })

  it('offers saving on a published post', () => {
    render(
      <PostDetailView
        post={{ ...basePost, clearance_status: 'approved' }}
        html='<p>Published body</p>'
        isOwner
        currentUserId='user-1'
      />,
    )

    expect(screen.getByTestId('post-save-button')).toBeInTheDocument()
  })

  it.each([
    ['pending_approval', 'Waiting for approval'],
    ['automod_held', 'Held by automod'],
    ['community_rejected', 'Rejected by this community'],
    ['community_removed', 'Removed from this community'],
  ] as const)('tells the viewer the %s state instead of the clearance notice', (state, title) => {
    render(
      <PostDetailView
        post={{ ...basePost, clearance_status: 'pending' }}
        html='<p>Unpublished body</p>'
        isOwner
        currentUserId='user-1'
        communityReviewState={state}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(title)
    expect(screen.queryByText('Pending review')).toBeNull()
    expect(screen.getByText('Unpublished body')).toBeInTheDocument()
    expect(screen.queryByTestId('post-save-button')).toBeNull()
  })

  it.each(['community_rejected', 'community_removed'] as const)(
    'shows the rejection reason as plain text for %s',
    state => {
      const reason = '<script>alert(1)</script> **bold** Please add a source link.'
      render(
        <PostDetailView
          post={{ ...basePost, clearance_status: 'approved' }}
          html='<p>Rejected body</p>'
          isOwner
          currentUserId='user-1'
          communityReviewState={state}
          communityRejectionReason={reason}
        />,
      )

      const reasonNode = screen.getByTestId('community-rejection-reason')
      expect(reasonNode).toHaveTextContent(`Reason from moderator: ${reason}`)
      expect(reasonNode.querySelector('script')).toBeNull()
      expect(reasonNode.querySelector('strong')).toBeNull()
    },
  )

  it.each([undefined, '', '   '])(
    'renders nothing extra when a rejected post has no reason (%j)',
    reason => {
      render(
        <PostDetailView
          post={{ ...basePost, clearance_status: 'approved' }}
          html='<p>Rejected body</p>'
          isOwner
          currentUserId='user-1'
          communityReviewState='community_rejected'
          communityRejectionReason={reason}
        />,
      )

      expect(screen.queryByTestId('community-rejection-reason')).toBeNull()
      expect(screen.queryByText(/Reason from moderator:/)).toBeNull()
    },
  )

  it('does not show a rejection reason on a published post', () => {
    render(
      <PostDetailView
        post={{ ...basePost, clearance_status: 'approved' }}
        html='<p>Published body</p>'
        isOwner
        currentUserId='user-1'
        communityRejectionReason='Should not render without review state.'
      />,
    )

    expect(screen.queryByTestId('community-rejection-reason')).toBeNull()
  })

  it.each(['community_removed', 'community_rejected'] as const)(
    'offers no menu for %s posts, so neither reporting nor sharing',
    state => {
      const viewer = {
        isAuthenticated: true,
        isOwner: false,
        isAdmin: false,
        currentUserId: 'mod-1',
      }
      const post = { ...basePost, clearance_status: 'approved' as const }

      expect(hasPostOverflowActions(post, viewer)).toBe(true)
      expect(hasPostOverflowActions({ ...post, community_review_state: state }, viewer)).toBe(false)
    },
  )
})
