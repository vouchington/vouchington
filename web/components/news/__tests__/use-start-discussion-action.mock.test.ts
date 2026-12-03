import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { ApiError } from '@vouchington/api-client'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { error: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)

const { mockCreateLinkPost } = vi.hoisted(() => ({
  mockCreateLinkPost: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  createLinkPost: mockCreateLinkPost,
}))

vi.mock(import('@/lib/email-verification-recovery-context'), async importOriginal => ({
  ...(await importOriginal()),
  useEmailVerificationRecovery: () => ({
    openEmailVerificationRecovery: vi.fn<VitestLooseMock>(),
  }),
}))

import { useStartDiscussionAction } from '../use-start-discussion-action'

describe('useStartDiscussionAction', () => {
  beforeEach(() => {
    mockCreateLinkPost.mockReset()
    vi.mocked(toast.error).mockReset()
  })

  it('shows the formatted posting limit and retry time on 429 CONTRIBUTION_QUOTA_EXCEEDED', async () => {
    mockCreateLinkPost.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 1_723,
      }),
    )

    const { result } = renderHook(() => useStartDiscussionAction({ urlId: 'url-1' }))

    await act(async () => {
      await result.current.handleStartDiscussion()
    })

    expect(toast.error).toHaveBeenCalledWith(
      'You have reached the posting limit. You can try again in 29 minutes.',
    )
  })
})
