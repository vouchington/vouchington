import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import type { TopicClaim } from '@/types/topic-claims'

const {
  mockGetTopic,
  mockGetTopicClaims,
  mockGetCurrentUser,
  mockRedirect,
  mockPermanentRedirect,
  mockNotFound,
  mockHeaders,
} = vi.hoisted(() => ({
  mockGetTopic: vi.fn<VitestLooseMock>(),
  mockGetTopicClaims: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockRedirect: vi.fn<VitestLooseMock>(),
  mockPermanentRedirect: vi.fn<VitestLooseMock>(() => {
    throw new Error('PERMANENT_REDIRECT')
  }),
  mockNotFound: vi.fn<VitestLooseMock>(() => {
    throw new Error('NOT_FOUND')
  }),
  mockHeaders: vi.fn<VitestLooseMock>().mockResolvedValue({ get: () => null }),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getTopic: mockGetTopic,
  getTopicClaims: mockGetTopicClaims,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      ...navMockModule,
      redirect: mockRedirect,
      permanentRedirect: mockPermanentRedirect,
      notFound: mockNotFound,
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('next/headers'), () => ({
  headers: mockHeaders,
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav data-pw='breadcrumbs' />,
}))

vi.mock(import('@/components/topic-claims/claim-topic-form'), () => ({
  ClaimTopicForm: ({ onSuccess }: { onSuccess: (claimId: string) => void }) => (
    <button
      type='button'
      data-pw='claim-topic-form'
      aria-label='Complete claim'
      onClick={() => onSuccess('claim-1')}
    />
  ),
}))

vi.mock(import('@/components/topic-claims/domain-verification-panel'), () => ({
  DomainVerificationPanel: ({
    ref,
    claim,
    onVerified,
  }: {
    ref?: React.Ref<HTMLDivElement>
    claim: TopicClaim
    onVerified: (claim: TopicClaim) => void
  }) => (
    <div
      ref={ref}
      tabIndex={-1}
      data-pw='domain-verification-panel'
    >
      <button
        type='button'
        aria-label='Complete verification'
        onClick={() => onVerified(claim)}
      />
    </div>
  ),
}))

import ClaimTopicPage from './page'

const signedInUser = { id: 'user-1', roles: [] }
const mockNav = createNavMock()

describe('ClaimTopicPage', () => {
  beforeEach(() => {
    mockNav.reset()
    vi.clearAllMocks()
    mockGetTopicClaims.mockResolvedValue({ results: [] })
  })

  it('propagates a claims read failure instead of offering a new claim', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
    mockGetTopicClaims.mockRejectedValueOnce(new Error('Claims unavailable'))
    await expect(ClaimTopicPage({ params: Promise.resolve({ slug: 'my-topic' }) })).rejects.toThrow(
      'Claims unavailable',
    )
  })

  it('shows not found for a slug with no topic', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
    mockGetTopicClaims.mockRejectedValueOnce(new ApiError('Topic not found', 404))
    await expect(ClaimTopicPage({ params: Promise.resolve({ slug: 'missing' }) })).rejects.toThrow(
      'NOT_FOUND',
    )
  })

  it('redirects to login when not signed in', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(null)
    mockRedirect.mockImplementationOnce(() => {
      throw new Error('REDIRECT')
    })

    await expect(ClaimTopicPage({ params: Promise.resolve({ slug: 'my-topic' }) })).rejects.toThrow(
      'REDIRECT',
    )

    expect(mockRedirect).toHaveBeenCalledWith('/login?next=%2Ftopic-claims%2Fmy-topic')
  })

  it('renders ClaimTopicForm when no existing claim', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
    mockGetTopicClaims.mockResolvedValueOnce({ results: [] })

    render(await ClaimTopicPage({ params: Promise.resolve({ slug: 'my-topic' }) }))

    expect(screen.getByText('Claim this topic')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Complete claim' }))
    expect(mockNav.refresh).toHaveBeenCalledOnce()
  })

  it('renders DomainVerificationPanel when active claim exists', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
    mockGetTopicClaims.mockResolvedValueOnce({
      results: [
        {
          id: 'claim-1',
          topic_id: 'topic-abc',
          claimant_user_id: 'user-1',
          claimed_role: 'Card issuer',
          evidence: '',
          verification_method: null,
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
        },
      ],
    })

    const { container } = render(
      await ClaimTopicPage({ params: Promise.resolve({ slug: 'topic-abc' }) }),
    )

    expect(container.querySelector('[data-pw="domain-verification-panel"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Complete verification' }))
    expect(mockNav.refresh).toHaveBeenCalledOnce()
  })

  it('requests only the caller’s latest claim including past decisions', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
    mockGetTopicClaims.mockResolvedValueOnce({ results: [] })

    const { container } = render(
      await ClaimTopicPage({ params: Promise.resolve({ slug: 'topic-abc' }) }),
    )

    expect(container.querySelector('[data-pw="claim-topic-form"]')).not.toBeNull()
    expect(mockGetTopicClaims).toHaveBeenCalledWith('topic-abc', false, true, 1)
  })

  it.each([
    ['Verified', { verified_at: '2026-01-01' }, null],
    ['Rejected', { rejected_at: '2026-01-01', rejection_reason: 'Missing proof' }, 'Missing proof'],
    [
      'Revoked',
      {
        verified_at: '2026-01-01',
        revoked_at: '2026-02-01',
        revocation_reason: 'Ownership changed',
      },
      'Ownership changed',
    ],
  ] as const)(
    'shows %s and offers a fresh claim only after a negative decision',
    async (label, claim, reason) => {
      mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
      mockGetTopicClaims.mockResolvedValueOnce({ results: [claim] })
      render(await ClaimTopicPage({ params: Promise.resolve({ slug: 'acme' }) }))
      expect(screen.getByText(label)).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Complete verification' })).toBeNull()
      const retry = screen.queryByRole('button', { name: 'Complete claim' })
      expect(Boolean(retry)).toBe(reason !== null)
      expect(screen.getByRole('heading', { name: label }).parentElement?.textContent).toBe(
        label + (reason ?? ''),
      )
    },
  )

  it.each(['rejected_at', 'revoked_at'])('focuses the replacement panel after %s', async field => {
    const params = Promise.resolve({ slug: 'acme' })
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser).mockResolvedValueOnce(signedInUser)
    mockGetTopicClaims
      .mockResolvedValueOnce({ results: [{ id: 'previous', [field]: '2026-03-01' }] })
      .mockResolvedValueOnce({ results: [] })
      .mockResolvedValueOnce({ results: [{ id: 'claim-1' }] })
    const { rerender } = render(await ClaimTopicPage({ params }))
    const retry = screen.getByRole('button', { name: 'Complete claim' })
    retry.focus()
    fireEvent.click(retry)
    rerender(await ClaimTopicPage({ params }))
    expect(
      screen.getByRole('button', { name: 'Complete verification' }).parentElement,
    ).toHaveFocus()
  })

  it('prefers a live claim when a topic merge brings in newer rejected history', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
    mockGetTopicClaims
      .mockResolvedValueOnce({
        results: [{ rejected_at: '2026-03-01', rejection_reason: 'Missing proof' }],
      })
      .mockResolvedValueOnce({ results: [{ verified_at: '2026-01-01' }] })
    render(await ClaimTopicPage({ params: Promise.resolve({ slug: 'acme' }) }))
    expect(mockGetTopicClaims).toHaveBeenNthCalledWith(2, 'acme', true, true, 1)
    expect(screen.getByText('Verified')).toBeVisible()
    expect(screen.queryByText('Missing proof')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Complete claim' })).toBeNull()
  })

  it('confirms the date and evidence instead of asking for another submission', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
    const claim = { submitted_at: '2026-02-12T12:00:00Z', evidence: 'Proof of ownership' }
    mockGetTopicClaims.mockResolvedValueOnce({ results: [claim] })
    render(await ClaimTopicPage({ params: Promise.resolve({ slug: 'acme' }) }))
    expect(screen.getByText('Pending review')).toBeVisible()
    expect(screen.getByText('Proof of ownership')).toBeVisible()
    expect(screen.getByText(/Feb 12, 2026/)).toHaveAttribute('datetime', claim.submitted_at)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('redirects a signed-in UUID lookup to the topic claim slug', async () => {
    const topicId = '019e0000-0000-7000-8000-000000000001'
    mockGetCurrentUser.mockResolvedValueOnce(signedInUser)
    mockGetTopic.mockResolvedValueOnce({ topic: { id: topicId, slug: 'my-topic' } })

    await expect(ClaimTopicPage({ params: Promise.resolve({ slug: topicId }) })).rejects.toThrow(
      'PERMANENT_REDIRECT',
    )
    expect(mockPermanentRedirect).toHaveBeenCalledWith('/topic-claims/my-topic')
    expect(mockGetTopicClaims).not.toHaveBeenCalled()
  })
})

describe('read ordering', () => {
  it('starts the claims read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', roles: [] })
    await renderWhileTranslationsPend(mockGetTopicClaims, () =>
      ClaimTopicPage({ params: Promise.resolve({ slug: 'acme' }) }),
    )

    expect(mockGetTopicClaims).toHaveBeenCalled()
  })
})
