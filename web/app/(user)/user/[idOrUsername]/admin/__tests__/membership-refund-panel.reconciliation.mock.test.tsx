import { ApiError } from '@vouchington/api-client'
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

function panelData(status: string) {
  return { operations: [], charges: status === 'present' ? [charge] : [] }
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

  it('shows an empty list only after a successful retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetchCharges.mockRejectedValueOnce(new Error('Unavailable'))
    await act(async () => {
      render(
        <MembershipRefundPanel
          actorUserId='admin-1'
          userId='user-1'
        />,
      )
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load refundable charges')
    expect(screen.queryByText(/No refundable charges/)).toBeNull()
    mockFetchCharges.mockResolvedValueOnce(panelData('empty'))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    })
    expect(screen.getByText(/No refundable charges/)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
    expect(mockCreateMembershipRefund).not.toHaveBeenCalled()
  })

  it('keeps a committed refund locked through a limit error and failed retry saves', async () => {
    const limit = new ApiError('Limit', 409, { code: 'MEMBERSHIP_REFUND_PENDING_LIMIT_REACHED' })
    mockCreateMembershipRefund
      .mockRejectedValueOnce(limit)
      .mockRejectedValueOnce(limit)
      .mockResolvedValueOnce({ outcome: 'completed', cancellation_status: 'not_requested' })
    renderRefundForm()
    await submitRefund()
    const original = mockCreateMembershipRefund.mock.calls[0]![0]
    expect(mockToastError).toHaveBeenCalledWith(
      'This refund is still pending because the charge has reached the refund limit.',
    )
    expect(screen.getByRole('button', { name: 'Reconciling Refund' })).toBeDisabled()
    expect(JSON.parse(sessionStorage.getItem(storageKey)!).idempotencyKey).toBe(
      original.idempotency_key,
    )
    const save = vi
      .spyOn(Object.getPrototypeOf(sessionStorage) as Storage, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      })
    await act(() => vi.advanceTimersByTimeAsync(300_000))
    expect(save).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Reconciling Refund' })).toBeDisabled()
    expect(screen.getByRole('checkbox')).toBeDisabled()
    await act(() => vi.advanceTimersByTimeAsync(300_000))
    expect(mockCreateMembershipRefund.mock.calls).toEqual([[original], [original], [original]])
    expect(mockToastSuccess).toHaveBeenCalledOnce()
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
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A saved refund could not be read. Its status is unknown. Check the payment in Stripe before starting another refund.',
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(mockCreateMembershipRefund).toHaveBeenCalledOnce()
  })

  describe.each(['empty', 'failed', 'present'])('when the list is %s', status => {
    it.each(['interrupted', 'network', 'timeout', 'server'])(
      'locks and replays the first submission after a %s interruption',
      async failure => {
        if (failure === 'interrupted')
          mockCreateMembershipRefund.mockReturnValueOnce(new Promise(() => {}))
        else
          mockCreateMembershipRefund.mockRejectedValueOnce(
            failure === 'server'
              ? new ApiError('Unavailable', 503)
              : failure === 'timeout'
                ? new ApiError('Timeout', 408)
                : new TypeError('Network error'),
          )
        const first = renderRefundForm()
        fireEvent.change(screen.getByPlaceholderText(/For example/), { target: { value: '5.25' } })
        await submitRefund()
        const original = mockCreateMembershipRefund.mock.calls[0]![0]
        expect(original.amount).toEqual({ amount: 525, currency: 'usd' })
        expect(original.idempotency_key).toEqual(expect.any(String))
        expect(screen.getByDisplayValue('5.25')).toBeDisabled()
        fireEvent.submit(first.container.querySelector('form')!)
        expect(mockCreateMembershipRefund).toHaveBeenCalledOnce()
        first.unmount()
        mockFetchCharges.mockResolvedValue(panelData(status))
        if (status === 'failed') {
          vi.spyOn(console, 'error').mockImplementation(() => {})
          mockFetchCharges.mockRejectedValueOnce(new Error('Unavailable'))
        }
        mockCreateMembershipRefund.mockResolvedValueOnce({
          outcome: 'completed',
          cancellation_status: 'not_requested',
        })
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
        await act(() => vi.advanceTimersByTimeAsync(failure === 'interrupted' ? 0 : 300_000))
        expect(mockCreateMembershipRefund.mock.calls).toEqual([[original], [original]])
        expect(mockToastSuccess).toHaveBeenCalledWith('Goodwill refund issued')
        expect(sessionStorage.getItem(storageKey)).toBeNull()
      },
    )
  })

  it('ignores a late first response after the restored operation completes', async () => {
    const pending = Promise.withResolvers<never>()
    mockCreateMembershipRefund
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ outcome: 'completed', cancellation_status: 'not_requested' })
    const first = renderRefundForm()
    await submitRefund()
    first.unmount()
    renderRefundForm([])
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(mockToastSuccess).toHaveBeenCalledOnce()
    await act(async () => {
      pending.reject(new Error('Late timeout'))
    })
    expect(sessionStorage.getItem(storageKey)).toBeNull()
    expect(mockToastError).not.toHaveBeenCalled()
  })

  it('keeps an operation conflict and a later authorization failure pending', async () => {
    mockCreateMembershipRefund
      .mockRejectedValueOnce(new ApiError('Conflict', 409, { code: 'MEMBERSHIP_REFUND_CONFLICT' }))
      .mockRejectedValueOnce(new ApiError('Forbidden', 403))
    renderRefundForm()
    await submitRefund()
    await act(() => vi.advanceTimersByTimeAsync(300_000))
    expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Reconciling Refund' })).toBeDisabled()
    expect(sessionStorage.getItem(storageKey)).not.toBeNull()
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
      mockFetchCharges.mockResolvedValue(panelData(status))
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
      expect(mockToastError).toHaveBeenCalledWith('Failed to issue refund')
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
