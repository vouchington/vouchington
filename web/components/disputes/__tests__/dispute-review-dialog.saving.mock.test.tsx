import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const { mockCreateReviewDispute } = vi.hoisted(() => ({
  mockCreateReviewDispute: vi.fn<VitestLooseMock>(),
}))

// Control the close and reopen lifecycle independently of the portal animation.
vi.mock(import('@/components/ui/dialog'), () => {
  const content = ({ children }: { children: React.ReactNode }) => children
  return {
    Dialog: ({
      open,
      children,
      onOpenChange,
    }: React.ComponentProps<typeof import('@/components/ui/dialog').Dialog>) =>
      open ? (
        <>
          <button
            type='button'
            onClick={() => onOpenChange?.(false)}
          >
            Dismiss
          </button>
          {children}
        </>
      ) : null,
    DialogContent: content,
    DialogHeader: content,
    DialogTitle: content,
    DialogDescription: content,
  } as unknown as typeof import('@/components/ui/dialog')
})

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
  async function reopenClaim(
    settle?: (send: PromiseWithResolvers<void>) => void,
    guarded = false,
    closeWith = 'Dismiss',
  ) {
    const send = Promise.withResolvers<void>()
    mockCreateReviewDispute.mockReturnValueOnce(send.promise)
    const change = vi.fn<(open: boolean) => void>()
    const dialog = (open: boolean) => (
      <DisputeReviewDialog
        open={open}
        onOpenChange={change}
        postId='post-1'
        topicId='topic-1'
      />
    )
    const { rerender } = render(dialog(true))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'defamatory' } })
    fireEvent.change(screen.getByLabelText(/your claim/i), {
      target: { value: 'Incorrect dates' },
    })
    fireEvent.click(screen.getByRole('button', { name: /submit dispute/i }))
    await waitFor(() => expect(screen.getByLabelText(/your claim/i)).toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: closeWith }))
    expect(change).toHaveBeenCalledExactlyOnceWith(false)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    vi.useFakeTimers()
    try {
      const canLeave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
      rerender(dialog(false))
      expect(canLeave()).toBe(true)
      await act(async () => {
        settle?.(send)
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500)
      })
      expect(canLeave()).toBe(!guarded)
      rerender(dialog(true))
    } finally {
      vi.useRealTimers()
    }
    return send
  }

  async function reopenPendingClaim() {
    const send = await reopenClaim()
    const claim = screen.getByLabelText(/your claim/i)
    expect(claim).toHaveValue('Incorrect dates')
    expect(claim).toBeDisabled()
    return send
  }

  it('shows confirmation for the original pending claim after reopening', async () => {
    const send = await reopenPendingClaim()
    send.resolve()
    expect(await screen.findByRole('link')).toHaveAttribute('href', '/my/disputes')
  })

  it('restores editing after reopening when the claim fails', async () => {
    const send = await reopenPendingClaim()
    send.reject(new Error('Send failed'))
    await waitFor(() => expect(screen.getByLabelText(/your claim/i)).toBeEnabled())
    expect(screen.getByLabelText(/your claim/i)).toHaveValue('Incorrect dates')
  })

  it('shows a successful filing that completed while closed', async () => {
    await reopenClaim(send => send.resolve())
    expect(screen.getByRole('link')).toHaveAttribute('href', '/my/disputes')
  })

  it.each(['Dismiss', 'Cancel'])('keeps a failed claim after %s', async closeWith => {
    await reopenClaim(send => send.reject(new Error('Send failed')), true, closeWith)
    expect(screen.getByRole('alert')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.getByRole('alertdialog')).toBeVisible()
    expect(screen.getByLabelText(/your claim/i)).toBeEnabled()
    expect(screen.getByLabelText(/your claim/i)).toHaveValue('Incorrect dates')
  })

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
    await waitFor(() => expect(screen.getByLabelText(/your claim/i)).toBeEnabled())
    expect(reason).toBeEnabled()
    expect(reason).toHaveValue('defamatory')
    expect(claim).toHaveValue('Typed before sending')
  })
})
