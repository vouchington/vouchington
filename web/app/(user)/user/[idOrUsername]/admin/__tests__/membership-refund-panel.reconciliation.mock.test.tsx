import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import type { RefundableCharge } from '@/types/api-responses'
import { MembershipRefundPanel } from '../membership-refund-panel'
import { MembershipRefundForm } from '../membership-refund-form'

const {
  mockFetchCharges,
  mockCreateMembershipRefund,
  mockToastSuccess,
  mockToastWarning,
  mockToastError,
} = vi.hoisted(() => ({
  mockFetchCharges: vi.fn<VitestLooseMock>(),
  mockCreateMembershipRefund: vi.fn<VitestLooseMock>(),
  mockToastSuccess: vi.fn<VitestLooseMock>(),
  mockToastWarning: vi.fn<VitestLooseMock>(),
  mockToastError: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: {
        success: mockToastSuccess,
        warning: mockToastWarning,
        error: mockToastError,
      },
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/api/client/memberships'), async importOriginal => ({
  ...(await importOriginal()),
  fetchRefundableCharges: mockFetchCharges,
  createMembershipRefund: mockCreateMembershipRefund,
}))

const storageKey = 'voucha:membership-refund-attempt:v2:admin-1:user-1'

const charge: RefundableCharge = {
  charge_id: 'ch_reconciliation',
  payment_intent_id: null,
  invoice_id: 'in_reconciliation',
  amount: { amount: 2000, currency: 'usd' },
  amount_refunded: { amount: 0, currency: 'usd' },
  created_at: '2026-01-15T00:00:00.000Z',
  description: 'Annual plan',
}

const nav = createNavMock()
const onReload = vi.fn<VitestLooseMock>()

function renderRefundForm(charges: RefundableCharge[] = [charge]) {
  return render(
    <MembershipRefundForm
      actorUserId='admin-1'
      userId='user-1'
      charges={charges}
      onReload={onReload}
    />,
  )
}

async function submitRefund() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Issue Refund|Refund & Revoke Access/ }))
  })
}

describe('MembershipRefundPanel reconciliation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T12:00:00.000Z'))
    vi.clearAllMocks()
    mockCreateMembershipRefund.mockReset()
    nav.reset()
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each(['{', 'wrong target'])('blocks refunds for unreadable saved data (%s)', async value => {
    mockCreateMembershipRefund.mockResolvedValue({ outcome: 'reconciling', retry_after_seconds: 1 })
    const first = renderRefundForm()
    await submitRefund()
    first.unmount()
    const saved = sessionStorage.getItem(storageKey)!
    sessionStorage.setItem(storageKey, value === '{' ? value : saved.replaceAll('user-1', 'user-2'))
    renderRefundForm()
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(screen.getByRole('alert')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
    expect(mockCreateMembershipRefund).toHaveBeenCalledOnce()
  })

  it.each(['empty', 'failed', 'present'])(
    'keeps the saved refund reachable when the charge list is %s',
    async status => {
      mockCreateMembershipRefund.mockResolvedValue({
        outcome: 'reconciling',
        retry_after_seconds: 1,
      })
      const first = renderRefundForm()
      fireEvent.change(screen.getByPlaceholderText(/For example/), { target: { value: '5.25' } })
      await submitRefund()
      const original = mockCreateMembershipRefund.mock.calls[0]![0]
      first.unmount()
      mockFetchCharges.mockResolvedValue({ charges: status === 'present' ? [charge] : [] })
      if (status === 'failed') {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mockFetchCharges.mockRejectedValueOnce(new Error('Unavailable'))
      }
      await act(async () => {
        render(
          <MembershipRefundPanel
            actorUserId='admin-1'
            userId='user-1'
          />,
        )
      })
      expect(screen.getByText('ch_reconciliation')).toBeVisible()
      expect(screen.getByText('$5.25')).toBeVisible()
      expect(screen.getByDisplayValue('5.25')).toBeDisabled()
      expect(screen.queryByRole('button', { name: 'Issue Refund' })).toBeNull()
      await act(() => vi.advanceTimersByTimeAsync(1000))
      await act(() => vi.advanceTimersByTimeAsync(1000))
      mockCreateMembershipRefund.mockRejectedValueOnce(new Error('Network unavailable'))
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(mockToastError).toHaveBeenCalledWith('Network unavailable')
      expect(screen.getByRole('button', { name: 'Reconciling Refund' })).toBeDisabled()
      await act(() => vi.advanceTimersByTimeAsync(300_000))
      mockCreateMembershipRefund.mockResolvedValueOnce({
        outcome: 'completed',
        cancellation_status: 'not_requested',
      })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Check Again' }))
      })
      expect(original.idempotency_key).toEqual(expect.any(String))
      expect(mockCreateMembershipRefund.mock.calls).toEqual(
        Array.from({ length: 5 }, () => [original]),
      )
      expect(mockToastSuccess).toHaveBeenCalledWith('Goodwill refund issued')
      expect(sessionStorage.getItem(storageKey)).toBeNull()
      expect(screen.queryByRole('button', { name: 'Check Again' })).toBeNull()
      expect(screen.queryByText(/No refundable charges/) !== null).toBe(status !== 'present')
    },
  )
})
