import {
  mockCreateCommunityPost,
  mockRouterPush,
  mockSearchMyCommunities,
  mockToastError,
  resetDiscussInCommunityMocks,
  sourcePost,
} from '@/test-helpers/components/posts/discuss-in-community-action.mock-support'

import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'

import { beforeEach, describe, expect, it } from 'vitest'

import { DiscussInCommunityAction } from '../discuss-in-community-action'

import {
  makeCommunitiesSearchResponse,
  makeCommunity,
} from '@/test-helpers/api-responses/communities'

describe('DiscussInCommunityAction', () => {
  beforeEach(() => {
    resetDiscussInCommunityMocks()
  })

  it('excludes archived communities from the selector', async () => {
    mockSearchMyCommunities.mockResolvedValue(
      makeCommunitiesSearchResponse({
        communities: [
          makeCommunity({
            id: 'archived-community',
            name: 'Archived Community',
            slug: 'archived-community',
            archived_at: '2026-01-01T00:00:00Z',
            archived_by_id: 'user-1',
          }),
          makeCommunity({
            id: 'active-community',
            name: 'Active Community',
            slug: 'active-community',
          }),
        ],
      }),
    )

    render(
      <DiscussInCommunityAction
        postId={sourcePost.id}
        source={{ title: sourcePost.title, canonicalPath: '/discussion/source-1' }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /discuss/i }))

    await screen.findByText('Active Community')
    expect(screen.queryByText('Archived Community')).toBeNull()
  })

  it('shows toast.error when createCommunityPost throws', async () => {
    mockSearchMyCommunities.mockResolvedValue(
      makeCommunitiesSearchResponse({
        communities: [
          makeCommunity({ id: 'community-1', name: 'Test Community', slug: 'test-community' }),
        ],
      }),
    )
    mockCreateCommunityPost.mockRejectedValue(new Error('Server error'))

    render(
      <DiscussInCommunityAction
        postId={sourcePost.id}
        source={{ title: sourcePost.title, canonicalPath: '/discussion/source-1' }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /discuss/i }))

    await screen.findByText('Test Community')
    fireEvent.click(screen.getByRole('button', { name: 'Start discussion' }))

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('Could not start discussion.')
    })
    expect(mockRouterPush).not.toHaveBeenCalled()
    const retry = screen.getByRole('button', { name: 'Start discussion' })
    await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false))
  })

  it('shows inline retry time and /plans link on 429 CONTRIBUTION_QUOTA_EXCEEDED', async () => {
    mockSearchMyCommunities.mockResolvedValue(
      makeCommunitiesSearchResponse({
        communities: [
          makeCommunity({ id: 'community-1', name: 'Test Community', slug: 'test-community' }),
        ],
      }),
    )
    mockCreateCommunityPost.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 900,
        can_upgrade: true,
      }),
    )

    render(
      <DiscussInCommunityAction
        postId={sourcePost.id}
        source={{ title: sourcePost.title, canonicalPath: '/discussion/source-1' }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /discuss/i }))

    await screen.findByText('Test Community')
    fireEvent.click(screen.getByRole('button', { name: 'Start discussion' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the posting limit. You can try again in 15 minutes.',
    )
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
    expect(mockToastError).not.toHaveBeenCalled()
  })
})
