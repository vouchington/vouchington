import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { updateAdminReviewQueuePost } from '@/lib/api/client'
import { makeResponse } from '@/test-helpers/admin/review-queue'
import { AdminReviewQueueClient } from './review-queue-client'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client'), () => ({
  updateAdminReviewQueuePost: vi.fn<VitestLooseMock>(),
  markPostForReview: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/moderation-exposure'), () => ({
  getExposureState: vi.fn<VitestLooseMock>().mockResolvedValue({
    exposure: { count: 0, threshold: 10, in_cooldown: false, cooldown_ends_at: null },
  }),
  recordMediaReveal: vi.fn<VitestLooseMock>(),
}))

const mockUpdateAdminReviewQueuePost = vi.mocked(updateAdminReviewQueuePost)

describe('AdminReviewQueueClient with overlapping updates', () => {
  it('keeps each post locked until its own update finishes', async () => {
    const finish = new Map<string, () => void>()
    mockUpdateAdminReviewQueuePost.mockImplementation(
      (id: string) =>
        new Promise(resolve => {
          finish.set(id, () =>
            resolve({ post: { id, clearance_status: 'rejected', clearance_updated_at: null } }),
          )
        }),
    )
    render(<AdminReviewQueueClient initialData={makeResponse()} />)
    const rejectPost = screen.getByRole('button', { name: /Reject Flagged post/i })
    const rejectComment = screen.getByRole('button', { name: /Reject Flagged comment/i })

    fireEvent.click(rejectPost)
    fireEvent.click(rejectComment)
    expect(rejectPost).toBeDisabled()
    expect(rejectComment).toBeDisabled()

    await act(async () => finish.get('comment-1')!())
    expect(rejectComment).toBeEnabled()
    expect(rejectPost).toBeDisabled()

    await act(async () => finish.get('post-1')!())
    expect(rejectPost).toBeEnabled()
  })
})
