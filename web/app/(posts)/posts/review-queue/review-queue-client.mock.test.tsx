import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markPostForReview, updateAdminReviewQueuePost } from '@/lib/api/client'
import ReviewQueueLayout from './layout'
import { AdminReviewQueueClient } from './review-queue-client'
import { makeResponse } from '@/test-helpers/admin/review-queue'
import ReviewQueuePage from './page'

const mockQueue = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/api/server'), () => ({ getAdminReviewQueue: mockQueue }))
vi.mock(import('@/components/ui/breadcrumb'), () => ({ Breadcrumbs: () => null }))

const mockUser = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockUser }))

const mockToastSuccess = vi.hoisted(() => vi.fn<VitestLooseMock>())
const mockToastError = vi.hoisted(() => vi.fn<VitestLooseMock>())
const mockRefresh = vi.hoisted(() => vi.fn<VitestLooseMock>())
const { mockGetExposureState, mockRecordMediaReveal } = vi.hoisted(() => ({
  mockGetExposureState: vi.fn<VitestLooseMock>(),
  mockRecordMediaReveal: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        prefetch: _prefetch,
        ...props
      }: {
        children: ReactNode
        href: string
        prefetch?: boolean
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

vi.mock(
  import('next/navigation'),
  () =>
    ({
      redirect: () => {
        throw new Error('NEXT_REDIRECT')
      },
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: {
        success: mockToastSuccess,
        error: mockToastError,
      },
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/api/client'), () => ({
  updateAdminReviewQueuePost: vi.fn<VitestLooseMock>(),
  markPostForReview: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/moderation-exposure'), () => ({
  getExposureState: mockGetExposureState,
  recordMediaReveal: mockRecordMediaReveal,
}))

const mockUpdateAdminReviewQueuePost = vi.mocked(updateAdminReviewQueuePost)
const mockMarkPostForReview = vi.mocked(markPostForReview)

describe('AdminReviewQueueClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const exposure = { count: 0, threshold: 10, in_cooldown: false, cooldown_ends_at: null }
    mockGetExposureState.mockResolvedValue({ exposure })
    mockRecordMediaReveal.mockResolvedValue({ exposure })
  })

  it('redirects a regular user away from the review queue', async () => {
    mockUser.mockResolvedValue({ roles: [] })
    await expect(ReviewQueueLayout({ children: 'queue' })).rejects.toThrow('NEXT_REDIRECT')
  })

  it.each(['administrator', 'moderator'])('admits %s to the review queue', async role => {
    mockUser.mockResolvedValue({ roles: [role] })
    await expect(ReviewQueueLayout({ children: 'queue' })).resolves.toBe('queue')
  })

  it('follows the queue cursor without reporting either page size as the total', async () => {
    const data = makeResponse()
    const last = makeResponse()
    last.results = data.results.splice(2)
    data.page_info = { ...data.page_info, has_next_page: true, end_cursor: 'a+b=' }
    mockQueue.mockResolvedValueOnce(data).mockResolvedValueOnce(last)
    const view = render(await ReviewQueuePage({ searchParams: Promise.resolve({}) }))
    expect(screen.queryByText('Flagged topic')).toBeNull()
    expect(screen.getByText('2+ queued posts')).toBeInTheDocument()
    const next = screen.getByRole<HTMLAnchorElement>('link', { name: 'Next' })
    const after = new URL(next.href).searchParams.get('after')!
    view.rerender(await ReviewQueuePage({ searchParams: Promise.resolve({ after }) }))
    expect(mockQueue).toHaveBeenLastCalledWith({ limit: 30, after: 'a+b=' })
    expect(screen.getByText('Flagged topic')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Next' })).toBeNull()
    expect(screen.queryByText(/queued posts/)).toBeNull()
  })

  it('renders queued posts and provider-neutral moderation summaries', () => {
    const { container } = render(<AdminReviewQueueClient initialData={makeResponse()} />)

    expect(screen.getByRole('heading', { name: 'Review Queue' })).toBeInTheDocument()
    expect(screen.getByText('Flagged post')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Flagged post' }).getAttribute('href')).toBe(
      '/discussion/flagged-post',
    )
    expect(screen.getByText('Flagged post')).toHaveAttribute('lang', 'ar')
    expect(screen.getByText('Flagged post')).toHaveAttribute('dir', 'rtl')
    expect(screen.queryByRole('link', { name: 'Flagged comment' })).toBeNull()
    expect(screen.getByText('Flagged comment')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Flagged topic' }).getAttribute('href')).toBe(
      '/topic-recommendations?q=Flagged%20topic',
    )
    const flaggedPostRow = screen.getByText('Flagged post').closest('tr')
    expect(flaggedPostRow).not.toBeNull()
    expect(within(flaggedPostRow!).getAllByText('Rejected')).toHaveLength(2)
    expect(within(flaggedPostRow!).getByText('flagged')).toBeInTheDocument()
    expect(screen.queryByText('provider flagged')).toBeNull()
    expect(screen.queryByText('OpenAI:')).toBeNull()
    expect(screen.queryByText('Spam:')).toBeNull()
    const flaggedTopicRow = screen.getByText('Flagged topic').closest('tr')
    expect(flaggedTopicRow).not.toBeNull()
    expect(within(flaggedTopicRow!).getByText('pending')).toBeInTheDocument()
    expect(screen.getByText('3 queued posts, 2 flagged by automated checks')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="moderation-sla-badge"]')).not.toBeNull()
  })

  it('uses singular wording when exactly one post is queued', () => {
    const data = makeResponse()
    data.results = data.results.slice(0, 1)
    render(<AdminReviewQueueClient initialData={data} />)

    expect(screen.getByText('1 queued post, 1 flagged by automated checks')).toBeInTheDocument()
  })

  it('keeps the first-page cap while refreshing after approval', async () => {
    const data = makeResponse()
    data.page_info = { ...data.page_info, has_next_page: true, end_cursor: 'cursor' }
    mockUpdateAdminReviewQueuePost.mockResolvedValue({
      post: { id: 'post-1', clearance_status: 'approved', clearance_updated_at: null },
    })
    render(<AdminReviewQueueClient initialData={data} />)
    fireEvent.click(screen.getByRole('button', { name: /Approve Flagged post/i }))
    await waitFor(() => expect(screen.queryByText('Flagged post')).toBeNull())
    expect(screen.getByText('3+ queued posts')).toBeInTheDocument()
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('approves a post and removes it from the queue', async () => {
    mockUpdateAdminReviewQueuePost.mockResolvedValue({
      post: { id: 'post-1', clearance_status: 'approved', clearance_updated_at: null },
    })

    render(<AdminReviewQueueClient initialData={makeResponse()} />)

    fireEvent.click(screen.getByRole('button', { name: /Approve Flagged post/i }))

    await waitFor(() => {
      expect(mockUpdateAdminReviewQueuePost).toHaveBeenCalledWith('post-1', 'approved')
    })
    await waitFor(() => {
      expect(screen.queryByText('Flagged post')).toBeNull()
    })
    expect(mockToastSuccess).toHaveBeenCalledWith('Post approved')
  })

  it('keeps rejected posts in the queue', async () => {
    mockUpdateAdminReviewQueuePost.mockResolvedValue({
      post: {
        id: 'comment-1',
        clearance_status: 'rejected',
        clearance_updated_at: new Date().toISOString(),
      },
    })

    render(<AdminReviewQueueClient initialData={makeResponse()} />)

    fireEvent.click(screen.getByRole('button', { name: /Reject Flagged comment/i }))

    await waitFor(() => {
      expect(mockUpdateAdminReviewQueuePost).toHaveBeenCalledWith('comment-1', 'rejected')
    })
    await waitFor(() => {
      expect(screen.getByText('Flagged comment')).toBeInTheDocument()
    })
    const rejectedCommentRow = screen.getByText('Flagged comment').closest('tr')
    expect(rejectedCommentRow).not.toBeNull()
    expect(within(rejectedCommentRow!).getByText('Rejected')).toBeInTheDocument()
    expect(mockToastSuccess).toHaveBeenCalledWith('Post rejected')
  })

  it.each([true, false])('scopes a cleared page to the page (has next %s)', async hasNext => {
    const data = makeResponse()
    data.results = data.results.slice(0, 1)
    data.page_info = { ...data.page_info, has_next_page: hasNext, end_cursor: 'cursor' }
    mockUpdateAdminReviewQueuePost.mockResolvedValue({
      post: { id: 'post-1', clearance_status: 'approved', clearance_updated_at: null },
    })
    render(
      <AdminReviewQueueClient
        initialData={data}
        isContinuation={!hasNext}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Approve Flagged post/i }))
    await waitFor(() => expect(screen.queryByText('Flagged post')).toBeNull())
    expect(screen.queryByText('No posts need review.')).toBeNull()
    expect(screen.getByText('No posts left on this page.')).toBeInTheDocument()
    expect(Boolean(screen.queryByRole('link', { name: 'Next' }))).toBe(hasNext)
  })

  it('renders empty state', () => {
    render(
      <AdminReviewQueueClient
        initialData={{
          results: [],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )

    expect(screen.getByText('No posts need review.')).toBeInTheDocument()
  })

  it('renders Mark for Re-review button for each post', () => {
    render(<AdminReviewQueueClient initialData={makeResponse()} />)

    expect(
      screen.getByRole('button', { name: /Mark for re-review Flagged post/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Mark for re-review Flagged comment/i }),
    ).toBeInTheDocument()
  })

  it('clicking Mark for Re-review calls markPostForReview and toasts success', async () => {
    mockMarkPostForReview.mockResolvedValue({ clearance_status: 'in_review' })

    render(<AdminReviewQueueClient initialData={makeResponse()} />)

    fireEvent.click(screen.getByRole('button', { name: /Mark for re-review Flagged post/i }))

    await waitFor(() => {
      expect(mockMarkPostForReview).toHaveBeenCalledWith('post-1')
    })
    await waitFor(() => {
      expect(screen.getByText('Flagged post')).toBeInTheDocument()
    })
    expect(mockToastSuccess).toHaveBeenCalledWith('Post marked for re-review')
  })

  it('records one review-queue reveal for a sensitive post media group', async () => {
    render(<AdminReviewQueueClient initialData={makeResponse()} />)

    const revealButton = screen.getByRole('button', { name: /sensitive content/i })
    await waitFor(() => expect(revealButton).toBeEnabled())
    fireEvent.click(revealButton)

    await waitFor(() => {
      expect(mockRecordMediaReveal).toHaveBeenCalledOnce()
    })
    expect(mockRecordMediaReveal).toHaveBeenCalledWith({
      postId: 'post-1',
      surface: 'review_queue',
    })
  })
})
