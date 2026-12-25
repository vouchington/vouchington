import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import type { CommunityModerationReport, CommunityPostsResponseBody } from '@/types/api-responses'

const mockNav = createNavMock()

const { mockDismissBanEvasion, mockRejectPost, mockUsePaginatedList } = vi.hoisted(() => ({
  mockDismissBanEvasion: vi.fn<() => Promise<void>>(),
  mockRejectPost: vi.fn<VitestLooseMock>(),
  mockUsePaginatedList: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/hooks/use-paginated-list'), () => ({
  usePaginatedList: mockUsePaginatedList,
}))

vi.mock(import('@/lib/api/client'), () => ({ rejectPost: mockRejectPost }))

vi.mock(import('@/lib/api/client/community-ban-evasion'), () => ({
  confirmCommunityBanEvasion: vi.fn<() => Promise<void>>(),
  dismissCommunityBanEvasion: mockDismissBanEvasion,
}))

import { ModQueue } from '../mod-queue'

describe('ModQueue keyboard focus', () => {
  afterEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it('moves the focus to the rejection reason, and to the post when it is cancelled', () => {
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(makePostsResponse()))
    renderPosts()

    const reject = screen.getByRole('button', { name: 'Reject' })
    reject.focus()
    fireEvent.click(reject)
    expect(screen.getByLabelText('Rejection reason')).toHaveFocus()

    const cancel = screen.getByRole('button', { name: 'Cancel' })
    cancel.focus()
    fireEvent.click(cancel)
    expect(document.activeElement).toHaveAttribute('data-post-id', 'post-1')
  })

  it('moves the focus to the next post, not to one of its buttons, after a rejection', async () => {
    const data = makePostsResponse()
    data.results.push({ __entity_type: 'post', id: 'post-2' })
    data.posts['post-2'] = { ...data.posts['post-1']!, id: 'post-2', title: 'Second post' }
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(data))
    mockRejectPost.mockResolvedValueOnce(undefined)
    renderPosts(data)

    const reject = screen.getAllByRole('button', { name: 'Reject' })[0]!
    reject.focus()
    fireEvent.click(reject)
    const confirm = screen.getByRole('button', { name: 'Confirm Reject' })
    confirm.focus()
    fireEvent.click(confirm)

    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-post-id', 'post-2'))
    expect(screen.queryByText('Pending post')).toBeNull()
  })

  it('moves the focus to the empty message after the last item is decided', async () => {
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(makePostsResponse()))
    mockRejectPost.mockResolvedValueOnce(undefined)
    renderPosts()

    screen.getByRole('button', { name: 'Reject' }).focus()
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    const confirm = screen.getByRole('button', { name: 'Confirm Reject' })
    confirm.focus()
    fireEvent.click(confirm)

    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute('data-pw', 'mod-queue-empty'),
    )
  })

  it('moves the focus on after a ban-evasion report, which has no shortcuts', async () => {
    mockUsePaginatedList.mockImplementation((data: CommunityPostsResponseBody) =>
      makePaginatedListState(data),
    )
    mockDismissBanEvasion.mockResolvedValue(undefined)
    const posts = { ...makePostsResponse(), results: [], posts: {} }
    render(
      <ModQueue
        data={posts}
        reportsData={{
          reports: ['report-1', 'report-2', 'report-3'].map(makeBanEvasionReport),
        }}
        communitySlug='credit-cards'
      />,
    )
    const dismiss = (index: number) => {
      const button = screen.getAllByRole('button', { name: 'Dismiss flag' })[index]!
      button.focus()
      fireEvent.click(button)
    }

    dismiss(1)
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute('data-report-id', 'report-3'),
    )
    dismiss(1)
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute('data-report-id', 'report-1'),
    )
    dismiss(0)
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute('data-pw', 'mod-queue-empty'),
    )
  })
})

function renderPosts(data = makePostsResponse()) {
  return render(
    <ModQueue
      data={data}
      reportsData={{ reports: [] }}
      communitySlug='credit-cards'
      activeTab='posts'
      activeTabIsExplicit
    />,
  )
}

function makePaginatedListState(data: CommunityPostsResponseBody) {
  return {
    pages: [data],
    hasNextPage: false,
    endCursor: null,
    loadMore: vi.fn<() => void>(),
    fetchError: null,
    clearError: vi.fn<() => void>(),
  }
}

function makePostsResponse(): CommunityPostsResponseBody {
  const post = {
    id: 'post-1',
    title: 'Pending post',
    markdown: 'Please review this.',
    created_at: '2026-05-31T00:00:00.000Z',
  } as CommunityPostsResponseBody['posts'][string]

  return {
    results: [{ __entity_type: 'post', id: post.id }],
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    posts: { [post.id]: post },
    posts_metrics: {},
  }
}

function makeBanEvasionReport(id: string): CommunityModerationReport {
  return {
    id,
    created_at: '2026-05-31T00:00:00.000Z',
    reviewed_at: null,
    entity_type: 'user',
    entity_id: `suspect-${id}`,
    admin_action_path: null,
    target_content: null,
    target_label: '@new-account',
    target_path: '/user/new-account',
    reason: 'other',
    note: null,
    status: 'pending',
    report_count: 1,
    resolved_by_id: null,
    community_ban_evasion: {
      community_id: 'community-1',
      community_slug: 'credit-cards',
      source_user_id: 'source-user',
      source_username: 'banned-user',
      source_display_name: null,
      score: 0.8,
      flagged_at: '2026-05-31T00:00:00.000Z',
    },
  }
}
