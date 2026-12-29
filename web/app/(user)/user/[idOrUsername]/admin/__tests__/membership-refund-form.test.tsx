import { ApiError } from '@vouchington/api-client'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  mockCreateMembershipRefund,
  mockRefresh,
  mockToastError,
  mockToastSuccess,
  mockToastWarning,
  onReload,
  renderMembershipRefundForm as renderRefundForm,
  resetMembershipRefundFormTest,
} from '@/test-helpers/app/user/membership-refund-form.mock-support'

const storageMethodSpies: Array<{ mockRestore(): void }> = []

function makeStorageMethodThrow(method: 'setItem' | 'removeItem') {
  const storagePrototype = Object.getPrototypeOf(sessionStorage) as Storage
  const spy = vi.spyOn(storagePrototype, method).mockImplementation(() => {
    throw new DOMException('Storage unavailable', 'QuotaExceededError')
  })
  storageMethodSpies.push(spy)
  return spy
}

describe('MembershipRefundForm', () => {
  beforeEach(resetMembershipRefundFormTest)

  afterEach(() => {
    for (const spy of storageMethodSpies.splice(0)) spy.mockRestore()
  })

  it('does not send a refund when the first save fails', async () => {
    makeStorageMethodThrow('setItem')
    const { container } = renderRefundForm()
    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        'The refund was not sent because this browser cannot save it.',
      ),
    )
    expect(mockCreateMembershipRefund).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Issue Refund' })).toBeEnabled()
    expect(sessionStorage).toHaveLength(0)
  })

  it('keeps a pending access cancellation locked after the first save', async () => {
    mockCreateMembershipRefund.mockResolvedValueOnce({
      cancellation_status: 'pending',
      outcome: 'completed',
      refund: { id: 're_pending' },
    })
    const { container } = renderRefundForm()

    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.change(screen.getByPlaceholderText(/For example, 5\.00/), {
      target: { value: '500' },
    })
    fireEvent.submit(container.querySelector('form')!)

    await waitFor(() =>
      expect(mockToastWarning).toHaveBeenCalledWith(
        'Refund reconciliation is continuing automatically.',
      ),
    )
    expect(mockCreateMembershipRefund).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Reconciling Refund' })).toBeDisabled()
    expect(screen.getByPlaceholderText(/For example, 5\.00/)).toBeDisabled()
    expect(screen.getByRole('checkbox')).toBeChecked()
  })

  it.each([
    [
      'MEMBERSHIP_REFUND_STOPPED',
      'This refund has stopped. Resolve it in Stripe, then close it here.',
    ],
    [
      'MEMBERSHIP_REFUND_CLOSED',
      'This refund request was closed. Check the member’s refunds and subscription before trying again.',
    ],
    ['MEMBERSHIP_REFUND_CHARGE_UNAVAILABLE', 'No refundable charge was found for this payment.'],
    [
      'MEMBERSHIP_REFUND_LIMIT_REACHED',
      'This charge has reached the local refund limit. Review the charge with support before taking further action.',
    ],
  ] as const)('shows translated guidance for %s', async (code, message) => {
    mockCreateMembershipRefund.mockRejectedValueOnce(new ApiError('backend detail', 409, { code }))
    const { container } = renderRefundForm()
    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith(message))
  })

  it('shows error toast when the refund API call fails', async () => {
    mockCreateMembershipRefund.mockRejectedValue(new Error('Stripe error'))
    const { container } = renderRefundForm()

    fireEvent.submit(container.querySelector('form')!)

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('Failed to issue refund')
    })
    expect(onReload).not.toHaveBeenCalled()
  })

  it.each([
    new ApiError('Invalid amount', 400),
    new ApiError('Limit reached', 409, { code: 'MEMBERSHIP_REFUND_LIMIT_REACHED' }),
  ])('unlocks the form after a definite rejection %s', async error => {
    mockCreateMembershipRefund.mockRejectedValueOnce(error).mockResolvedValueOnce({
      cancellation_status: 'not_requested',
      outcome: 'completed',
      refund: { id: 're_changed' },
    })
    const { container } = renderRefundForm()

    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(mockToastError).toHaveBeenCalledOnce())
    expect(sessionStorage).toHaveLength(0)
    await waitFor(() => expect(screen.getByPlaceholderText(/For example/)).toBeEnabled())
    fireEvent.change(screen.getByPlaceholderText(/For example, 5\.00/), {
      target: { value: '500' },
    })
    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(2))

    expect(mockCreateMembershipRefund.mock.calls[1]![0].idempotency_key).not.toBe(
      mockCreateMembershipRefund.mock.calls[0]![0].idempotency_key,
    )
  })

  it('rotates the idempotency token after a successful refund', async () => {
    const { container } = renderRefundForm()

    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Issue Refund' })).toBeEnabled())
    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(2))

    expect(mockCreateMembershipRefund.mock.calls[1]![0].idempotency_key).not.toBe(
      mockCreateMembershipRefund.mock.calls[0]![0].idempotency_key,
    )
  })

  it('finishes terminal cleanup when storage removal fails and rotates the next intent token', async () => {
    const removeItem = makeStorageMethodThrow('removeItem')
    const { container } = renderRefundForm()

    fireEvent.change(screen.getByPlaceholderText(/For example, 5\.00/), {
      target: { value: '500' },
    })
    fireEvent.change(screen.getByPlaceholderText(/Internal note/), {
      target: { value: '  First attempt  ' },
    })
    fireEvent.submit(container.querySelector('form')!)

    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledWith('Goodwill refund issued'))
    expect(mockCreateMembershipRefund).toHaveBeenCalledOnce()
    expect(removeItem).toHaveBeenCalledOnce()
    expect(mockToastSuccess).toHaveBeenCalledWith('Goodwill refund issued')
    expect(mockToastError).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText(/For example, 5\.00/)).toHaveValue('')
    expect(screen.getByPlaceholderText(/Internal note/)).toHaveValue('')
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    expect(onReload).toHaveBeenCalledOnce()
    expect(mockRefresh).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Issue Refund' })).toBeEnabled())

    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(mockCreateMembershipRefund).toHaveBeenCalledTimes(2))

    expect(mockCreateMembershipRefund.mock.calls[1]![0].idempotency_key).not.toBe(
      mockCreateMembershipRefund.mock.calls[0]![0].idempotency_key,
    )
  })
})
