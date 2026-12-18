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

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  redirect: mockRedirect as unknown as typeof import('next/navigation').redirect,
  usePathname: () => '/my/membership',
}))

vi.mock(import('../membership-activation-status'), () => ({
  MembershipActivationStatus: () => (
    <div data-testid='membership-activation-status'>Activating membership</div>
  ),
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
      'NEXT_REDIRECT:/login',
    )

    expect(mockRedirect).toHaveBeenCalledWith('/login')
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

  it.each<readonly [string, { checkout?: string | string[] }]>([
    ['string query param', { checkout: 'success' }],
    ['array query param', { checkout: ['other', 'success'] }],
  ])(
    'renders the activating state on checkout=success when membership is null (%s)',
    async (_label, query) => {
      mockGetMembership.mockResolvedValueOnce(emptyOverview(null))

      render(await MembershipPage({ searchParams: Promise.resolve(query) }))

      expect(screen.getByTestId('membership-activation-status')).toBeInTheDocument()
      expect(screen.queryByText("You don't have an active membership.")).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'View Plans' })).not.toBeInTheDocument()
    },
  )

  it('renders the activating state on checkout=success when membership is paused and not yet entitled', async () => {
    mockGetMembership.mockResolvedValueOnce(emptyOverview(makeMembership({ status: 'paused' })))

    render(await MembershipPage({ searchParams: Promise.resolve({ checkout: 'success' }) }))

    expect(screen.getByTestId('membership-activation-status')).toBeInTheDocument()
    expect(screen.queryByTestId('membership-status')).not.toBeInTheDocument()
  })

  it('renders MembershipStatus directly on checkout=success when membership is already active', async () => {
    mockGetMembership.mockResolvedValueOnce(emptyOverview(makeMembership({ status: 'active' })))

    render(await MembershipPage({ searchParams: Promise.resolve({ checkout: 'success' }) }))

    expect(screen.getByTestId('membership-status')).toHaveTextContent('plus:active')
    expect(screen.queryByTestId('membership-activation-status')).not.toBeInTheDocument()
  })

  it('renders the no-membership card when visiting without checkout=success and no membership', async () => {
    mockGetMembership.mockResolvedValueOnce(emptyOverview(null))

    render(await MembershipPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByText("You don't have an active membership.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View Plans' })).toHaveAttribute('href', '/plans')
    expect(screen.queryByTestId('membership-activation-status')).not.toBeInTheDocument()
  })

  it('renders MembershipStatus when visiting without checkout=success and an active membership exists', async () => {
    mockGetMembership.mockResolvedValueOnce(emptyOverview(makeMembership({ plan: 'pro' })))

    render(await MembershipPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByTestId('membership-status')).toHaveTextContent('pro:active')
    expect(screen.queryByText("You don't have an active membership.")).not.toBeInTheDocument()
  })
})
