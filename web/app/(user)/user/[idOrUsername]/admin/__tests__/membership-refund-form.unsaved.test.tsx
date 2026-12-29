import { ApiError } from '@vouchington/api-client'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fakeCharge,
  mockCreateMembershipRefund,
  mockToastError,
  mockToastSuccess,
  onReload,
  resetMembershipRefundFormTest,
} from '@/test-helpers/app/user/membership-refund-form.mock-support'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { MembershipRefundForm } from '../membership-refund-form'
import { closeMembershipRefund, fetchRefundableCharges } from '@/lib/api/client/memberships'
import { MembershipRefundPanel } from '../membership-refund-panel'

describe('MembershipRefundForm with unsent text', () => {
  beforeEach(resetMembershipRefundFormTest)

  it.each([
    [/Amount/, '5.00'],
    [/Note/, 'Duplicate charge'],
  ] as const)('protects an unsent %s while resolving another refund', async (label, value) => {
    vi.mocked(fetchRefundableCharges).mockResolvedValueOnce({
      charges: [fakeCharge],
      operations: [
        {
          id: 'op',
          amount: fakeCharge.amount,
          requested_at: fakeCharge.created_at,
          cancellation_pending: false,
          stopped: true,
        },
      ],
    })
    renderWithSiteLink(
      <MembershipRefundPanel
        actorUserId='admin-1'
        userId='user-1'
      />,
    )
    const close = await screen.findByRole('button', { name: 'Close refund' })
    fireEvent.keyDown(screen.getAllByRole('combobox')[0]!, { key: 'ArrowDown' })
    fireEvent.click(await screen.findByRole('option', { name: 'Lost dispute' }))
    expect(close).toBeEnabled()
    expect(asksThenStays()).toBe(false)
    typeInto(label, value)
    expect(close).toBeDisabled()
    const hint = 'Submit the refund or clear the amount and note first.'
    expect(screen.getByText(hint)).toBeVisible()
    expect(close).toHaveAccessibleDescription(hint)
    expect(asksThenStays()).toBe(true)
    typeInto(label, '')
    expect(close).toBeEnabled()
    expect(screen.queryByText(hint)).not.toBeInTheDocument()
    expect(close).not.toHaveAttribute('aria-describedby')
    const pending = Promise.withResolvers<void>()
    vi.mocked(closeMembershipRefund).mockReturnValueOnce(pending.promise)
    fireEvent.click(close)
    expect(screen.getByLabelText(label)).toBeDisabled()
    pending.reject(new Error('Close failed'))
    await waitFor(() => expect(screen.getByLabelText(label)).toBeEnabled())
  })

  it('clears the warning when Stripe stops the refund', async () => {
    mockCreateMembershipRefund.mockRejectedValueOnce(
      new ApiError('Stopped', 409, { code: 'MEMBERSHIP_REFUND_STOPPED' }),
    )
    renderWithSiteLink(
      <MembershipRefundForm
        actorUserId='admin-1'
        charges={[fakeCharge]}
        onReload={onReload}
        userId='user-1'
      />,
    )
    typeInto(/Note/, 'Duplicate charge')
    expect(asksThenStays()).toBe(true)
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(mockToastError).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
  })

  it('asks until the refund is issued', async () => {
    renderWithSiteLink(
      <MembershipRefundForm
        actorUserId='admin-1'
        charges={[fakeCharge]}
        onReload={onReload}
        userId='user-1'
      />,
    )
    expect(asksThenStays()).toBe(false)
    typeInto(/Note/, 'Duplicate charge')
    expect(asksThenStays()).toBe(true)
    typeInto(/Note/, '')
    expect(asksThenStays()).toBe(false)
    typeInto(/Note/, 'Duplicate charge')
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
  })
})
