import { ApiError } from '@vouchington/api-client'
import { renderToString } from 'react-dom/server'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fakeCharge,
  mockCreateMembershipRefund,
  mockToastSuccess,
  renderMembershipRefundForm,
  resetMembershipRefundFormTest,
} from '@/test-helpers/app/user/membership-refund-form.mock-support'
import { fetchRefundableCharges, closeMembershipRefund } from '@/lib/api/client/memberships'
import type {
  MembershipRefundResponseBody,
  RefundableChargesResponseBody,
} from '@/types/api-responses'
import { MembershipRefundPanel } from '../membership-refund-panel'
import { MembershipRefundForm } from '../membership-refund-form'

const otherCharge = {
  ...fakeCharge,
  charge_id: 'ch_other',
  invoice_id: 'in_other',
  description: 'Monthly plan',
}

describe('MembershipRefundPanel reloads', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetMembershipRefundFormTest()
    vi.mocked(closeMembershipRefund).mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('restores a saved refund after hydration', async () => {
    mockCreateMembershipRefund.mockResolvedValueOnce({
      outcome: 'reconciling',
      retry_after_seconds: 1,
    })
    const first = renderMembershipRefundForm()
    await submitRefund()
    first.unmount()
    const form = (
      <MembershipRefundForm
        actorUserId='admin-1'
        userId='user-1'
        charges={[]}
        onReload={vi.fn<VitestLooseMock>()}
      />
    )
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(form)
    expect(container).toHaveTextContent(/No refundable charges/)
    render(form, { container, hydrate: true })
    expect(screen.getByText('ch_test')).toBeVisible()
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(mockCreateMembershipRefund.mock.calls[1]).toEqual(
      mockCreateMembershipRefund.mock.calls[0],
    )
    expect(mockToastSuccess).toHaveBeenCalledWith('Goodwill refund issued')
  })

  it('resets an editable draft when the charge changes', () => {
    const props = { actorUserId: 'admin-1', userId: 'user-1', onReload: vi.fn<VitestLooseMock>() }
    const view = render(
      <MembershipRefundForm
        {...props}
        charges={[fakeCharge]}
      />,
    )
    fireEvent.change(screen.getByLabelText(/Note/), { target: { value: 'First charge' } })
    view.rerender(
      <MembershipRefundForm
        {...props}
        charges={[{ ...fakeCharge, charge_id: 'ch_next' }]}
      />,
    )
    expect(screen.getByLabelText(/Note/)).toHaveValue('')
  })

  it.each(['failed then retried', 'missing', 'different invoice', 'unchanged'])(
    'binds a rejected replay to its own charge when the list is %s',
    async scenario => {
      const replay = Promise.withResolvers<MembershipRefundResponseBody>()
      mockCreateMembershipRefund
        .mockResolvedValueOnce({ outcome: 'reconciling', retry_after_seconds: 1 })
        .mockReturnValueOnce(replay.promise)
      const first = renderMembershipRefundForm()
      await submitCustomRefund()
      first.unmount()
      if (scenario === 'failed then retried') {
        vi.mocked(fetchRefundableCharges).mockResolvedValueOnce({
          charges: [],
          operations: [],
          charges_error_code: 'REFUND_CHARGES_UNAVAILABLE',
        })
      }
      vi.mocked(fetchRefundableCharges).mockResolvedValueOnce({
        charges:
          scenario === 'missing'
            ? [otherCharge]
            : [
                otherCharge,
                scenario === 'different invoice'
                  ? { ...fakeCharge, invoice_id: 'in_changed' }
                  : fakeCharge,
              ],
        operations: [],
      })
      await act(async () => {
        render(
          <MembershipRefundPanel
            actorUserId='admin-1'
            userId='user-1'
          />,
        )
      })
      await act(() => vi.advanceTimersByTimeAsync(1000))
      if (scenario === 'failed then retried') {
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
        })
      }
      expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(2)
      expectDraft(true)
      await act(async () => {
        replay.reject(new ApiError('Closed', 409, { code: 'MEMBERSHIP_REFUND_CLOSED' }))
      })
      expect(screen.getByRole('checkbox')).toBeEnabled()
      expectDraft(scenario === 'unchanged')
      expect(screen.getAllByRole('radio')[scenario === 'unchanged' ? 1 : 0]).toBeChecked()
      fireEvent.click(screen.getByText(/Monthly plan/))
      expectDraft(false)
    },
  )

  it.each(['changed', 'reordered'])(
    'keeps a rejected first submission on its charge when the list is %s',
    async scenario => {
      const reply = Promise.withResolvers<MembershipRefundResponseBody>()
      mockCreateMembershipRefund.mockReturnValueOnce(reply.promise)
      const props = { actorUserId: 'admin-1', userId: 'user-1', onReload: vi.fn<VitestLooseMock>() }
      const view = render(
        <MembershipRefundForm
          {...props}
          charges={[fakeCharge, otherCharge]}
        />,
      )
      await submitCustomRefund()
      view.rerender(
        <MembershipRefundForm
          {...props}
          charges={scenario === 'changed' ? [otherCharge] : [otherCharge, fakeCharge]}
        />,
      )
      await act(async () => {
        reply.reject(new ApiError('Limit', 409, { code: 'MEMBERSHIP_REFUND_LIMIT_REACHED' }))
      })
      expectDraft(scenario === 'reordered')
      expect(screen.getAllByRole('radio')[scenario === 'changed' ? 0 : 1]).toBeChecked()
    },
  )

  it.each([
    { trigger: 'Retry', requests: 2 },
    { trigger: 'close', requests: 2 },
    { trigger: 'close', requests: 1 },
    { trigger: 'Retry', requests: 3 },
  ])(
    'shows the reply to request $requests during a $trigger reload without replaying it',
    async ({ trigger, requests }) => {
      const reply = Promise.withResolvers<MembershipRefundResponseBody>()
      const reload = Promise.withResolvers<RefundableChargesResponseBody>()
      const pending = { outcome: 'reconciling', retry_after_seconds: 1 }
      if (requests > 1) {
        mockCreateMembershipRefund.mockResolvedValueOnce(pending)
        const first = renderMembershipRefundForm()
        await submitRefund()
        first.unmount()
      }
      if (requests === 3) mockCreateMembershipRefund.mockResolvedValueOnce(pending)
      mockCreateMembershipRefund.mockReturnValueOnce(reply.promise)
      vi.mocked(fetchRefundableCharges)
        .mockResolvedValueOnce({
          charges: trigger === 'Retry' ? [] : [fakeCharge],
          charges_error_code: trigger === 'Retry' ? 'REFUND_CHARGES_UNAVAILABLE' : undefined,
          operations:
            trigger === 'Retry'
              ? []
              : [
                  {
                    id: 'other',
                    amount: { amount: 1200, currency: 'usd' },
                    requested_at: '2026-07-01T12:00:00.000Z',
                    cancellation_pending: false,
                    stopped: true,
                  },
                ],
        })
        .mockReturnValueOnce(reload.promise)
        .mockResolvedValue({ charges: [fakeCharge], operations: [] })
      await act(async () => {
        render(
          <MembershipRefundPanel
            actorUserId='admin-1'
            userId='user-1'
          />,
        )
      })
      if (requests === 1) await submitRefund()
      else await act(() => vi.advanceTimersByTimeAsync(1000))
      if (requests === 3) await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(requests)
      if (trigger === 'close') {
        fireEvent.keyDown(screen.getAllByRole('combobox')[0]!, { key: 'ArrowDown' })
        fireEvent.click(screen.getByRole('option', { name: 'Lost dispute' }))
      }
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: trigger === 'Retry' ? 'Retry' : 'Close refund' }),
        )
      })
      expect(screen.getByText(/Loading charges/)).toBeVisible()
      await act(async () => {
        reply.resolve({
          refund: { id: 're_test' },
          outcome: 'completed',
          cancellation_status: 'not_requested',
        })
      })
      expect(mockToastSuccess).toHaveBeenCalledWith('Goodwill refund issued')
      await act(async () => {
        reload.resolve({ charges: [], operations: [] })
      })
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(requests)
      expect(screen.getByRole('button', { name: 'Issue Refund' })).toBeEnabled()
      expect(
        sessionStorage.getItem('voucha:membership-refund-attempt:v2:admin-1:user-1'),
      ).toBeNull()
      await submitRefund()
      expect(mockCreateMembershipRefund.mock.calls[requests]![0].idempotency_key).not.toBe(
        mockCreateMembershipRefund.mock.calls[0]![0].idempotency_key,
      )
    },
  )
})

async function submitRefund() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Issue Refund' }))
  })
}

async function submitCustomRefund() {
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' })
  fireEvent.click(screen.getByRole('option', { name: 'Requested by customer' }))
  fireEvent.change(screen.getByPlaceholderText(/For example/), { target: { value: '5.25' } })
  fireEvent.change(screen.getByLabelText(/Note/), { target: { value: 'Annual only' } })
  fireEvent.click(screen.getByRole('checkbox'))
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Refund & Revoke Access' }))
  })
}

function expectDraft(retained: boolean) {
  expect(screen.getByPlaceholderText(/For example/)).toHaveValue(retained ? '5.25' : '')
  expect(screen.getByLabelText(/Note/)).toHaveValue(retained ? 'Annual only' : '')
  expect(screen.getByRole('combobox')).toHaveTextContent(
    retained ? 'Requested by customer' : 'Goodwill',
  )
  expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', String(retained))
}
