import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import type { EffectiveMembership, MembershipResponseBody } from '@/types/api-responses'

const { mockFetchMembership, mockReplace } = vi.hoisted(() => ({
  mockFetchMembership: vi.fn<VitestLooseMock>(),
  mockReplace: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/memberships'), async importOriginal => ({
  ...(await importOriginal()),
  fetchMembership: mockFetchMembership,
}))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: (() => ({
    replace: mockReplace,
  })) as unknown as typeof import('next/navigation').useRouter,
}))

import { MembershipActivationStatus } from '../membership-activation-status'

const POLL_INTERVAL_MS = 2_000
const MAX_ATTEMPTS = 10

function makeOverview(membership: EffectiveMembership | null = null): MembershipResponseBody {
  return {
    membership,
    sources: [],
    pending: { grants: 0, switches: [], verifications: [], financial_operations: [] },
    management: membership ? { provider: 'stripe', destination: 'billing_portal' } : null,
  }
}

function makeActiveMembership(): EffectiveMembership {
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
  }
}

function renderActivation() {
  return render(
    <UiLocaleProvider uiLocale='en'>
      <MembershipActivationStatus />
    </UiLocaleProvider>,
  )
}

async function advancePollInterval() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    await vi.advanceTimersByTimeAsync(0)
  })
}

describe('MembershipActivationStatus', () => {
  beforeAll(() => {
    mergeMessages('en', enMessages)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders activating copy initially and waits before the first poll', () => {
    mockFetchMembership.mockResolvedValue(makeOverview(null))

    renderActivation()

    expect(screen.getByRole('heading', { name: 'Payment received' })).toBeVisible()
    expect(
      screen.getByText('Activating your membership. This page updates automatically.'),
    ).toBeVisible()
    expect(screen.queryByText("You don't have an active membership.")).not.toBeInTheDocument()
    expect(mockFetchMembership).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(1)
  })

  it('renders MembershipStatus and cleans the URL when a poll returns an active membership', async () => {
    mockFetchMembership
      .mockResolvedValueOnce(makeOverview(null))
      .mockResolvedValueOnce(makeOverview(makeActiveMembership()))

    renderActivation()

    await advancePollInterval()
    expect(mockFetchMembership).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: 'Payment received' })).toBeVisible()

    await advancePollInterval()
    expect(mockFetchMembership).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('heading', { name: 'plus Plan' })).toBeVisible()
    expect(screen.getByText('active')).toBeVisible()
    expect(mockReplace).toHaveBeenCalledWith('/my/membership')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops polling after the bounded number of attempts and shows the delayed fallback', async () => {
    mockFetchMembership.mockResolvedValue(makeOverview(null))

    renderActivation()

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await advancePollInterval()
    }

    expect(mockFetchMembership).toHaveBeenCalledTimes(MAX_ATTEMPTS)
    expect(
      screen.getByRole('heading', { name: 'Activation is taking longer than expected' }),
    ).toBeVisible()
    expect(
      screen.getByText(
        'Your payment was received, and your membership is still activating. Check again in a moment, or refresh this page.',
      ),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Check Again' })).toBeVisible()
    expect(screen.queryByText("You don't have an active membership.")).not.toBeInTheDocument()
    expect(vi.getTimerCount()).toBe(0)

    await advancePollInterval()
    expect(mockFetchMembership).toHaveBeenCalledTimes(MAX_ATTEMPTS)
  })

  it('continues past transient poll errors and activates once membership is ready', async () => {
    mockFetchMembership
      .mockRejectedValueOnce(new ApiError('Backend unavailable', 503))
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce(makeOverview(makeActiveMembership()))

    renderActivation()

    await advancePollInterval()
    expect(screen.getByRole('heading', { name: 'Payment received' })).toBeVisible()

    await advancePollInterval()
    expect(screen.getByRole('heading', { name: 'Payment received' })).toBeVisible()

    await advancePollInterval()
    expect(screen.getByRole('heading', { name: 'plus Plan' })).toBeVisible()
    expect(mockReplace).toHaveBeenCalledWith('/my/membership')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('triggers an immediate poll when Check Again is clicked after the delayed fallback', async () => {
    mockFetchMembership.mockResolvedValue(makeOverview(null))

    renderActivation()

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await advancePollInterval()
    }

    mockFetchMembership.mockResolvedValueOnce(makeOverview(makeActiveMembership()))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check Again' }))
    })

    expect(mockFetchMembership).toHaveBeenCalledTimes(MAX_ATTEMPTS + 1)
    expect(screen.getByRole('heading', { name: 'plus Plan' })).toBeVisible()
    expect(mockReplace).toHaveBeenCalledWith('/my/membership')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('redirects to /login and stops polling on 401', async () => {
    mockFetchMembership.mockRejectedValueOnce(new ApiError('Unauthorized', 401))

    renderActivation()
    await advancePollInterval()

    expect(mockReplace).toHaveBeenCalledWith('/login')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('aborts an in-flight poll and clears scheduled timers on unmount', async () => {
    let capturedSignal: AbortSignal | undefined
    mockFetchMembership.mockImplementationOnce(({ signal }: { signal?: AbortSignal } = {}) => {
      capturedSignal = signal
      return new Promise(() => {})
    })

    const { unmount } = renderActivation()

    await advancePollInterval()
    expect(capturedSignal).toBeDefined()
    expect(capturedSignal?.aborted).toBe(false)

    unmount()
    expect(capturedSignal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('surfaces the server error and stops polling when every attempt rejects with a 500 ApiError', async () => {
    mockFetchMembership.mockRejectedValue(new ApiError('Membership service unavailable', 500))

    renderActivation()

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await advancePollInterval()
    }

    expect(mockFetchMembership).toHaveBeenCalledTimes(MAX_ATTEMPTS)
    const alert = screen.getByRole('alert')
    expect(alert).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Could not check membership status' })).toBeVisible()
    expect(screen.getByText('Membership service unavailable')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Check Again' })).toBeVisible()
    expect(
      screen.queryByRole('heading', { name: 'Activation is taking longer than expected' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("You don't have an active membership.")).not.toBeInTheDocument()
    expect(vi.getTimerCount()).toBe(0)

    await advancePollInterval()
    expect(mockFetchMembership).toHaveBeenCalledTimes(MAX_ATTEMPTS)
  })

  it('renders generic error copy on persistent network failures and recovers when Check Again succeeds', async () => {
    mockFetchMembership.mockRejectedValue(new Error('network error'))

    renderActivation()

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await advancePollInterval()
    }

    expect(mockFetchMembership).toHaveBeenCalledTimes(MAX_ATTEMPTS)
    expect(screen.getByRole('heading', { name: 'Could not check membership status' })).toBeVisible()
    expect(
      screen.getByText(
        'We could not check your membership status right now. Try again in a moment.',
      ),
    ).toBeVisible()
    expect(vi.getTimerCount()).toBe(0)

    mockFetchMembership.mockResolvedValueOnce(makeOverview(makeActiveMembership()))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check Again' }))
    })

    expect(mockFetchMembership).toHaveBeenCalledTimes(MAX_ATTEMPTS + 1)
    expect(screen.getByRole('heading', { name: 'plus Plan' })).toBeVisible()
    expect(mockReplace).toHaveBeenCalledWith('/my/membership')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('shows the delayed fallback instead of error when an early failure is followed by non-entitled responses', async () => {
    mockFetchMembership
      .mockRejectedValueOnce(new ApiError('Backend unavailable', 503))
      .mockResolvedValue(makeOverview(null))

    renderActivation()

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await advancePollInterval()
    }

    expect(mockFetchMembership).toHaveBeenCalledTimes(MAX_ATTEMPTS)
    expect(
      screen.getByRole('heading', { name: 'Activation is taking longer than expected' }),
    ).toBeVisible()
    expect(
      screen.queryByRole('heading', { name: 'Could not check membership status' }),
    ).not.toBeInTheDocument()
    expect(vi.getTimerCount()).toBe(0)
  })
})
