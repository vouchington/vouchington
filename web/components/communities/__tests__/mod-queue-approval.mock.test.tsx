import '@/test-helpers/components/communities/sort-reports-select.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import type { CommunityPostsResponseBody } from '@/types/api-responses'

const mockNav = createNavMock()

const mocks = vi.hoisted(() => ({
  approvePost: vi.fn<VitestLooseMock>(),
  usePaginatedList: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/hooks/use-paginated-list'), () => ({
  usePaginatedList: mocks.usePaginatedList,
}))
vi.mock(import('@/lib/api/client'), () => ({
  approvePost: mocks.approvePost,
  rejectPost: vi.fn<VitestLooseMock>(),
  unpublishCommunityPost: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/moderation-exposure'), () => ({
  getExposureState: vi.fn<VitestLooseMock>().mockResolvedValue({
    exposure: {
      count: 0,
      count_capped: false,
      threshold: 10,
      in_cooldown: false,
      cooldown_ends_at: null,
    },
  }),
  recordMediaReveal: vi.fn<VitestLooseMock>(),
}))

import { ModQueue } from '../mod-queue'

const post = {
  id: 'post-1',
  title: 'Pending post',
  markdown: 'Please review this.',
  created_at: '2026-05-31T00:00:00.000Z',
  review_version: 'b'.repeat(64),
} as CommunityPostsResponseBody['posts'][string]

const data: CommunityPostsResponseBody = {
  results: [{ __entity_type: 'post', id: post.id }],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  posts: { [post.id]: post },
  posts_metrics: {},
}

describe('ModQueue approval of a changed post', () => {
  afterEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it('says the post changed and reloads the queue', async () => {
    const refreshLoadedPages = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    mocks.usePaginatedList.mockReturnValue({
      pages: [data],
      hasNextPage: false,
      endCursor: null,
      loadMore: vi.fn<() => void>(),
      fetchError: null,
      clearError: vi.fn<() => void>(),
      refreshLoadedPages,
    })
    mocks.approvePost.mockRejectedValueOnce(
      new ApiError('The post changed', 409, { code: 'COMMUNITY_POST_CONTENT_CHANGED' }),
    )

    render(
      <ModQueue
        data={data}
        reportsData={{ reports: [] }}
        communitySlug='credit-cards'
        isStaff
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))

    expect(
      await screen.findByText(
        'This post changed after you loaded it. Review the new version, then approve it.',
      ),
    ).toBeVisible()
    await waitFor(() => expect(refreshLoadedPages).toHaveBeenCalledOnce())
    expect(mocks.approvePost).toHaveBeenCalledWith(
      'credit-cards',
      'post-1',
      'b'.repeat(64),
      'staff_approved',
    )
    expect(screen.getByRole('button', { name: 'Approve' })).toBeVisible()
  })
})
