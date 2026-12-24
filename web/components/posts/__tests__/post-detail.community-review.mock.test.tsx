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

  it('offers a moderator of a removed post no menu, so neither reporting nor sharing', () => {
    const viewer = { isAuthenticated: true, isOwner: false, isAdmin: false, currentUserId: 'mod-1' }
    const post = { ...basePost, clearance_status: 'approved' as const }

    expect(hasPostOverflowActions(post, viewer)).toBe(true)
    expect(
      hasPostOverflowActions({ ...post, community_review_state: 'community_removed' }, viewer),
    ).toBe(false)
  })
})
