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

async function checkAgain() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Check Again' }))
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

  it('checks only on request until activation and cleans the checkout URL', async () => {
    mockFetchMembership
      .mockResolvedValueOnce(makeOverview(null))
      .mockResolvedValueOnce(makeOverview(makeActiveMembership()))

    renderActivation()
    expect(screen.getByRole('heading', { name: 'Payment received' })).toBeVisible()
    expect(screen.getByText(/your membership is still activating/)).toBeVisible()
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(mockFetchMembership).not.toHaveBeenCalled()

    await checkAgain()
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(mockFetchMembership).toHaveBeenCalledTimes(1)
    expect(mockReplace).not.toHaveBeenCalled()

    await checkAgain()
    expect(mockFetchMembership).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('heading', { name: 'plus Plan' })).toBeVisible()
    expect(mockReplace).toHaveBeenCalledWith('/my/membership')
  })

  it('redirects to /login on 401', async () => {
    mockFetchMembership.mockRejectedValueOnce(new ApiError('Unauthorized', 401))

    renderActivation()
    await checkAgain()

    expect(mockReplace).toHaveBeenCalledWith('/login')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('disables duplicate checks and aborts on unmount', async () => {
    let capturedSignal: AbortSignal | undefined
    mockFetchMembership.mockImplementationOnce(({ signal }: { signal?: AbortSignal } = {}) => {
      capturedSignal = signal
      return new Promise(() => {})
    })

    const { unmount } = renderActivation()

    await checkAgain()
    expect(screen.getByRole('button', { name: 'Check Again' })).toBeDisabled()
    expect(capturedSignal?.aborted).toBe(false)

    unmount()
    expect(capturedSignal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    [new ApiError('Membership service unavailable', 500), 'Membership service unavailable'],
    [
      new Error('network error'),
      'We could not check your membership status right now. Try again in a moment.',
    ],
  ])('shows a failed check and allows a manual retry for %s', async (error, message) => {
    mockFetchMembership
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(makeOverview(makeActiveMembership()))
    renderActivation()
    await checkAgain()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    await checkAgain()
    expect(mockFetchMembership).toHaveBeenCalledTimes(2)
    expect(mockReplace).toHaveBeenCalledWith('/my/membership')
  })
})
