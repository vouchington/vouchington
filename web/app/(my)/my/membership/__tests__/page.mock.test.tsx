import { post, captureException } from '@/test-helpers/lib/api/checkout-requests'
import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import type {
  EffectiveMembership,
  MembershipResponseBody,
  SubscriptionMembership,
} from '@/types/api-responses'

const { mockRequireCurrentUser, mockGetMembership, mockRedirect } = vi.hoisted(() => ({
  mockRequireCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetMembership: vi.fn<VitestLooseMock>(),
  mockRedirect: vi.fn<VitestLooseMock>((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

vi.mock(import('@/lib/auth/require-current-user'), async importOriginal => ({
  ...(await importOriginal()),
  requireCurrentUser: mockRequireCurrentUser,
}))

vi.mock(import('@/lib/api/server'), async importOriginal => ({
  ...(await importOriginal()),
  getMembership: mockGetMembership,
}))

vi.mock(
  import('next/headers'),
  () =>
    ({
      headers: async () => new Headers({ 'x-pathname': '/my/membership' }),
    }) as unknown as typeof import('next/headers'),
)

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  redirect: mockRedirect as unknown as typeof import('next/navigation').redirect,
  usePathname: () => '/my/membership',
}))

vi.mock(import('@/components/memberships/membership-status'), () => ({
  MembershipStatus: ({
    membership,
  }: {
    membership: EffectiveMembership | SubscriptionMembership
  }) => (
    <div data-testid='membership-status'>
      {membership.plan}:{membership.status}
    </div>
  ),
}))

import MembershipPage from '../page'

function emptyOverview(membership: EffectiveMembership | null = null): MembershipResponseBody {
  return {
    membership,
    sources: [],
    pending: { grants: 0, switches: [], verifications: [], financial_operations: [] },
    management: null,
  }
}

function makeMembership(overrides: Partial<EffectiveMembership> = {}): EffectiveMembership {
  return {
    __entity_type: 'membership',
    id: 'membership-1',
    user_id: 'user-1',
    plan: 'plus',
    status: 'active',
    started_at: '2026-01-01T12:00:00.000Z',
    expires_at: '2026-02-01T12:00:00.000Z',
    granted_by_id: null,
    cancelled_at: null,
    expired_at: null,
    past_due_at: null,
    paused_at: null,
    should_cancel_at_period_end: false,
    latest_change_id: null,
    created_at: '2026-01-01T12:00:00.000Z',
    updated_at: '2026-01-01T12:00:00.000Z',
    product: {
      id: 'product-1',
      plan: 'plus',
      interval: 'monthly',
      retired_at: null,
    },
    ...overrides,
  }
}

describe('MembershipPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequireCurrentUser.mockResolvedValue({ id: 'user-1', username: 'alice' })
    mockGetMembership.mockResolvedValue(emptyOverview(null))
  })

  it('redirects via requireCurrentUser without calling getMembership when signed out', async () => {
    mockRequireCurrentUser.mockRejectedValueOnce(new Error('NEXT_REDIRECT:/login'))

    await expect(
      MembershipPage({ searchParams: Promise.resolve({ checkout: 'success' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/login')

    expect(mockGetMembership).not.toHaveBeenCalled()
  })

  it('redirects to /login when getMembership returns 401', async () => {
    mockGetMembership.mockRejectedValueOnce(new ApiError('Unauthorized', 401))

    await expect(MembershipPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'NEXT_REDIRECT:/login?next=%2Fmy%2Fmembership',
    )
  })

  it.each([
    ['ApiError 500', new ApiError('Internal Server Error', 500), {}],
    ['network error after checkout', new Error('fetch failed'), { checkout: 'success' }],
  ] as const)(
    'propagates non-401 getMembership failures to the error boundary (%s)',
    async (_label, error, query) => {
      mockGetMembership.mockRejectedValueOnce(error)

      await expect(MembershipPage({ searchParams: Promise.resolve(query) })).rejects.toThrow(
        error.message,
      )

      expect(mockRedirect).not.toHaveBeenCalled()
    },
  )

  it('redirects an expired checkout session to login', async () => {
    post.mockRejectedValueOnce(new ApiError('Unauthorized', 401))
    await expect(
      MembershipPage({
        searchParams: Promise.resolve({ checkout: 'success', session_id: 'cs_test_expired' }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/login?next=%2Fmy%2Fmembership')
    expect(mockGetMembership).not.toHaveBeenCalled()
    expect(captureException).not.toHaveBeenCalled()
  })

  it.each([400, 403, 404, 409, 422, 429, 503])(
    'shows the stored active membership when confirmation fails with %i',
    async status => {
      const failure = new ApiError('Checkout unavailable', status)
      post.mockRejectedValueOnce(failure)
      mockGetMembership.mockResolvedValueOnce(emptyOverview(makeMembership()))
      render(
        await MembershipPage({
          searchParams: Promise.resolve({ checkout: 'success', session_id: 'cs_test_missing' }),
        }),
      )
      expect(captureException.mock.calls).toEqual(
        status === 503 ? [[failure, { tags: { flow: 'membership' } }]] : [],
      )
      expect(screen.getByTestId('membership-status')).toHaveTextContent('plus:active')
    },
  )

  it.each([
    [new ApiError('Unavailable', 503), true],
    [new ApiError('Rate limited', 429), false],
    [new ApiError('Invalid', 422), false],
    [new ApiError('Request timeout', 408), true],
    [new TypeError('fetch failed'), true],
    [new Error('Timeout'), true],
  ] as const)('keeps pending checkout retryable after %s', async (failure, reported) => {
    post.mockRejectedValueOnce(failure)
    window.history.replaceState(null, '', '/my/membership?checkout=success&session_id=cs_test_wait')
    const loadPage = () =>
      MembershipPage({
        searchParams: Promise.resolve(
          Object.fromEntries(new URLSearchParams(window.location.search)),
        ),
      })
    const view = render(await loadPage())
    expect(mockGetMembership).toHaveBeenCalledOnce()
    expect(screen.getByRole('status')).toHaveTextContent('Payment In Progress')
    expect(window.location.search).toBe('?checkout=success&session_id=cs_test_wait')
    view.unmount()
    post.mockResolvedValueOnce({ pending: false, overview: emptyOverview(makeMembership()) })
    render(await loadPage())
    expect(post).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('membership-status')).toHaveTextContent('plus:active')
    expect(window.location.search).toBe('')
    expect(captureException.mock.calls).toEqual(
      reported ? [[failure, { tags: { flow: 'membership' } }]] : [],
    )
  })

  it('shows pending and cleans the return URL without navigation', async () => {
    post.mockResolvedValueOnce({ pending: true })
    window.history.replaceState(
      null,
      '',
      '/my/membership?checkout=success&session_id=cs_test_123&keep=1#plan',
    )
    render(
      await MembershipPage({
        searchParams: Promise.resolve({ checkout: 'success', session_id: 'cs_test_123' }),
      }),
    )
    expect(post).toHaveBeenCalledWith('/api/v1/my/checkout-confirmation', {
      flow: 'membership',
      session_id: 'cs_test_123',
    })
    expect(post).toHaveBeenCalledBefore(mockGetMembership)
    expect(screen.getByRole('status')).toHaveTextContent('Payment In Progress')
    expect(window.location.search).toBe('?keep=1')
    expect(window.location.hash).toBe('#plan')
  })

  it('renders the confirmed plan without a second read from the replica', async () => {
    post.mockResolvedValueOnce({ pending: false, overview: emptyOverview(makeMembership()) })
    render(
      await MembershipPage({
        searchParams: Promise.resolve({ checkout: 'success', session_id: 'cs_test_123' }),
      }),
    )

    expect(screen.getByTestId('membership-status')).toHaveTextContent('plus:active')
    expect(mockGetMembership).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('renders the no-membership card when visiting without checkout=success and no membership', async () => {
    mockGetMembership.mockResolvedValueOnce(emptyOverview(null))

    render(await MembershipPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByText("You don't have an active membership.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View Plans' })).toHaveAttribute('href', '/plans')
    expect(post).not.toHaveBeenCalled()
  })

  it('renders MembershipStatus when visiting without checkout=success and an active membership exists', async () => {
    mockGetMembership.mockResolvedValueOnce(emptyOverview(makeMembership({ plan: 'pro' })))

    render(await MembershipPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByTestId('membership-status')).toHaveTextContent('pro:active')
    expect(screen.queryByText("You don't have an active membership.")).not.toBeInTheDocument()
  })
})
