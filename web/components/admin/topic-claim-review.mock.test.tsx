import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { mockAdminVerify, mockAdminReject, mockAdminRevoke, mockOnError, mockRefresh } = vi.hoisted(
  () => ({
    mockAdminVerify: vi.fn<VitestLooseMock>(),
    mockAdminReject: vi.fn<VitestLooseMock>(),
    mockAdminRevoke: vi.fn<VitestLooseMock>(),
    mockOnError: vi.fn<VitestLooseMock>(),
    mockRefresh: vi.fn<() => void>(),
  }),
)

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client/topic-claims'), () => ({
  adminVerifyTopicClaim: mockAdminVerify,
  adminRejectTopicClaim: mockAdminReject,
  adminRevokeTopicClaim: mockAdminRevoke,
}))

vi.mock(import('@/lib/on-error/on-error'), () => ({ default: mockOnError }))

import { TopicClaimList } from './topic-claim-list'
import { TopicClaimReview } from './topic-claim-review'
import type { TopicClaim } from '@/types/topic-claims'

function makeClaim(overrides: Partial<TopicClaim> = {}): TopicClaim {
  return {
    id: 'claim-1234',
    topic_id: 'topic-abcd',
    topic_name: 'Example topic',
    claimant_user_id: 'user-1',
    claimant_username: 'claimant',
    claimant_display_name: null,
    claimant_is_deleted: false,
    verification_method: null,
    claimed_role: 'Card issuer',
    evidence: 'See official website.',
    submitted_at: null,
    verified_at: null,
    verified_by_id: null,
    rejected_at: null,
    rejected_by_id: null,
    rejection_reason: null,
    revoked_at: null,
    revoked_by_id: null,
    revocation_reason: null,
    verification_hostname_id: null,
    verification_token_issued_at: null,
    domain_verified_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('TopicClaimReview', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('translates the missing-topic fallback without exposing its id', () => {
    render(<TopicClaimReview claim={makeClaim({ topic_name: 'topic' })} />)
    expect(screen.getByText('Topic')).toBeInTheDocument()
    expect(screen.queryByText('topic')).not.toBeInTheDocument()
    expect(screen.queryByText('topic-abcd')).not.toBeInTheDocument()
  })

  it('renders pending claim with verify and reject controls', () => {
    render(<TopicClaimReview claim={makeClaim()} />)
    expect(screen.getByText(/card issuer/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /verify/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /reject/i })).toBeInTheDocument()
    expect(screen.getByText('Pending')).toBeInTheDocument()
  })

  it('renders evidence text when present', () => {
    render(<TopicClaimReview claim={makeClaim()} />)
    expect(screen.getByText('See official website.')).toBeInTheDocument()
    expect(screen.getByText('Example topic')).toBeInTheDocument()
    expect(screen.getByText(/claimant/)).toBeInTheDocument()
    expect(screen.queryByText(/claim-1234|topic-abcd/)).not.toBeInTheDocument()
  })

  it('renders verified claim with revoke control', () => {
    render(<TopicClaimReview claim={makeClaim({ verified_at: '2026-01-02T00:00:00Z' })} />)
    expect(screen.getByRole('button', { name: /revoke/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /verify/i })).not.toBeInTheDocument()
    expect(screen.getByText('Verified')).toBeInTheDocument()
  })

  it('calls adminVerifyTopicClaim and refreshes on verify', async () => {
    mockAdminVerify.mockResolvedValueOnce({
      claim: makeClaim({ verified_at: '2026-01-02T00:00:00Z' }),
    })
    render(<TopicClaimReview claim={makeClaim()} />)

    fireEvent.click(screen.getByRole('button', { name: /verify/i }))

    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(mockAdminVerify).toHaveBeenCalledWith('claim-1234')
  })

  it('reject button is disabled until reason is entered', () => {
    render(<TopicClaimReview claim={makeClaim()} />)
    expect(screen.getByRole('button', { name: /reject/i })).toBeDisabled()

    fireEvent.change(screen.getByPlaceholderText(/rejection reason/i), {
      target: { value: 'Not verified' },
    })
    expect(screen.getByRole('button', { name: /reject/i })).not.toBeDisabled()
  })

  it('calls adminRejectTopicClaim with reason and refreshes', async () => {
    mockAdminReject.mockResolvedValueOnce({
      claim: makeClaim({ rejected_at: '2026-01-02T00:00:00Z' }),
    })
    render(<TopicClaimReview claim={makeClaim()} />)

    fireEvent.change(screen.getByPlaceholderText(/rejection reason/i), {
      target: { value: 'Not a real representative' },
    })
    fireEvent.click(screen.getByRole('button', { name: /reject/i }))

    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(mockAdminReject).toHaveBeenCalledWith('claim-1234', 'Not a real representative')
  })

  it('calls adminRevokeTopicClaim with reason and refreshes', async () => {
    mockAdminRevoke.mockResolvedValueOnce({
      claim: makeClaim({ verified_at: '2026-01-02T00:00:00Z', revoked_at: '2026-01-03T00:00:00Z' }),
    })
    render(<TopicClaimReview claim={makeClaim({ verified_at: '2026-01-02T00:00:00Z' })} />)

    fireEvent.change(screen.getByPlaceholderText(/revocation reason/i), {
      target: { value: 'Policy violation' },
    })
    fireEvent.click(screen.getByRole('button', { name: /revoke/i }))

    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(mockAdminRevoke).toHaveBeenCalledWith('claim-1234', 'Policy violation')
  })

  it.each(['reject', 'revoke'])(
    'locks the reason during %s and keeps it for retry on failure',
    async action => {
      const pending = Promise.withResolvers<never>()
      const revoke = action === 'revoke'
      const submit = revoke ? mockAdminRevoke : mockAdminReject
      submit.mockReturnValueOnce(pending.promise)
      mockOnError.mockReturnValueOnce('Try again')
      render(
        <TopicClaimReview
          claim={makeClaim({ verified_at: revoke ? '2026-01-02T00:00:00Z' : null })}
        />,
      )
      const input = screen.getByRole('textbox')
      fireEvent.change(input, { target: { value: 'Expired documents' } })
      const button = screen.getByRole('button', { name: revoke ? /revoke/i : /reject/i })
      fireEvent.click(button)
      expect(input).toBeDisabled()
      expect(button).toBeDisabled()
      pending.reject(new Error('offline'))
      expect(await screen.findByRole('alert')).toHaveTextContent('Try again')
      expect(input).toBeEnabled()
      expect(input).toHaveValue('Expired documents')
      expect(button).toBeEnabled()
      expect(mockRefresh).not.toHaveBeenCalled()
    },
  )

  it.each(['verify', 'reject'])('refreshes and disables a stale %s action on 404', async action => {
    const error = new ApiError('Claim not found or already resolved', 404)
    const submit = action === 'verify' ? mockAdminVerify : mockAdminReject
    submit.mockRejectedValueOnce(error)
    const onDecision = vi.fn<(id: string) => void>()
    render(
      <TopicClaimReview
        claim={makeClaim()}
        onDecision={onDecision}
      />,
    )
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Insufficient evidence' } })
    fireEvent.click(
      screen.getByRole('button', { name: action === 'verify' ? /verify/i : /reject/i }),
    )
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce())
    expect(onDecision).toHaveBeenCalledWith('claim-1234')
    expect(mockOnError).toHaveBeenCalledWith(error, { fallback: expect.any(String) })
    expect(screen.getByRole('button', { name: /verify/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /reject/i })).toBeDisabled()
  })

  it('announces a failed verification', async () => {
    mockAdminVerify.mockRejectedValueOnce(new Error('offline'))
    mockOnError.mockReturnValueOnce('Could not verify this claim.')
    render(<TopicClaimReview claim={makeClaim()} />)
    fireEvent.click(screen.getByRole('button', { name: /verify/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not verify this claim.')
  })

  it.each([false, true])(
    'focuses the empty message after the last decision (verified=%s)',
    async verified => {
      const claim = makeClaim({ verified_at: verified ? '2026-01-02T00:00:00Z' : null })
      const { rerender } = render(
        <TopicClaimList
          claims={[claim]}
          emptyMessage='No claims'
        />,
      )
      if (verified) fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Expired' } })
      const action = screen.getByRole('button', { name: verified ? /revoke/i : /verify/i })
      action.focus()
      fireEvent.click(action)
      // Wait for `startTransition(() => router.refresh())` to finish before `rerender`;
      // a queued transition can cause synchronous `rerender` to yield mid-flush when
      // `useTranslations()` reads its fulfilled thenable via `use()`.
      await waitFor(() => {
        expect(mockRefresh).toHaveBeenCalled()
        expect(action).toBeEnabled()
      })
      rerender(
        <TopicClaimList
          claims={[]}
          emptyMessage='No claims'
        />,
      )
      expect(screen.getByText('No claims')).toHaveFocus()
    },
  )

  it('has data-pw attribute', () => {
    const { container } = render(<TopicClaimReview claim={makeClaim()} />)
    expect(container.querySelector('[data-pw="topic-claim-review"]')).not.toBeNull()
  })
})
