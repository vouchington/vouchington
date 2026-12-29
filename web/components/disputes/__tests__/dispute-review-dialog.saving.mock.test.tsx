import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const { mockCreateReviewDispute } = vi.hoisted(() => ({
  mockCreateReviewDispute: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/disputes'), () => ({
  createReviewDispute: mockCreateReviewDispute,
}))

vi.mock(import('@/lib/on-error/on-error'), () => ({
  default: (_error: unknown, options: { fallback: string }) => options.fallback,
}))

vi.mock(import('@/hooks/use-turnstile-token'), () => ({
  useTurnstileToken: () => ({
    token: 'test-turnstile-token',
    reset: vi.fn<VitestLooseMock>(),
    containerRef: vi.fn<VitestLooseMock>(),
    isError: false,
    alwaysApprove: false,
  }),
}))

vi.mock(import('@/components/shared/turnstile-field'), () => ({
  TurnstileField: () => null,
}))

// A native select, so a reason can be picked without driving the Radix popup.
vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: ({
        children,
        value,
        onValueChange,
      }: {
        children: React.ReactNode
        value: string
        onValueChange: (value: string) => void
      }) => (
        <select
          aria-label='Reason'
          value={value}
          onChange={event => onValueChange(event.target.value)}
        >
          <option value=''>None</option>
          {children}
        </select>
      ),
      SelectTrigger: () => null,
      SelectValue: () => null,
      SelectContent: ({ children }: { children: React.ReactNode }) => children,
      SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => (
        <option value={value}>{children}</option>
      ),
    }) as unknown as typeof import('@/components/ui/select'),
)

import { DisputeReviewDialog } from '../dispute-review-dialog'

describe('DisputeReviewDialog while a dispute is sending', () => {
  it('locks the fields and keeps the claim after a failure', async () => {
    const send = Promise.withResolvers<never>()
    mockCreateReviewDispute.mockReturnValueOnce(send.promise)
    render(
      <DisputeReviewDialog
        open
        onOpenChange={vi.fn<() => void>()}
        postId='post-1'
        topicId='topic-1'
      />,
    )
    const reason = screen.getByRole('combobox', { name: 'Reason' })
    const claim = screen.getByLabelText(/your claim/i)
    fireEvent.change(reason, { target: { value: 'defamatory' } })
    fireEvent.change(claim, { target: { value: 'Typed before sending' } })
    fireEvent.click(screen.getByRole('button', { name: /submit dispute/i }))

    await waitFor(() => expect(reason).toBeDisabled())
    expect(claim).toBeDisabled()

    send.reject(new Error('Send failed'))
    await waitFor(() => expect(claim).toBeEnabled())
    expect(reason).toBeEnabled()
    expect(reason).toHaveValue('defamatory')
    expect(claim).toHaveValue('Typed before sending')
  })
})
