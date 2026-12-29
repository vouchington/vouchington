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

describe('MembershipRefundPanel reloads', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetMembershipRefundFormTest()
    vi.mocked(closeMembershipRefund).mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each(['Retry', 'close'])(
    'shows the saved refund reply during a %s reload without replaying it',
    async trigger => {
      const reply = Promise.withResolvers<MembershipRefundResponseBody>()
      const reload = Promise.withResolvers<RefundableChargesResponseBody>()
      mockCreateMembershipRefund
        .mockResolvedValueOnce({ outcome: 'reconciling', retry_after_seconds: 1 })
        .mockReturnValueOnce(reply.promise)
      const first = renderMembershipRefundForm()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Issue Refund' }))
      })
      first.unmount()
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
        .mockResolvedValue({ charges: [], operations: [] })
      await act(async () => {
        render(
          <MembershipRefundPanel
            actorUserId='admin-1'
            userId='user-1'
          />,
        )
      })
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(2)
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
        reload.resolve({ charges: [fakeCharge], operations: [] })
      })
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(2)
      expect(screen.getByText(/No refundable charges/)).toBeVisible()
    },
  )
})
