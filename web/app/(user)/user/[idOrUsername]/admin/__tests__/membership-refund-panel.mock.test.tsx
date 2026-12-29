import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MembershipRefundPanel } from '../membership-refund-panel'

const { mockClose, mockFetchRefundableCharges } = vi.hoisted(() => ({
  mockClose: vi.fn<VitestLooseMock>(),
  mockFetchRefundableCharges: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/memberships'), () => ({
  closeMembershipRefund: mockClose,
  fetchRefundableCharges: mockFetchRefundableCharges,
  createMembershipRefund: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('../membership-refund-form.tsx'),
  () =>
    ({
      MembershipRefundForm: ({
        actorUserId,
        userId,
        charges,
        onReload,
      }: {
        actorUserId: string
        userId: string
        charges: Array<{ charge_id: string }>
        onReload: () => void
      }) => (
        <div
          data-pw='membership-refund-form-stub'
          data-user-id={userId}
          data-actor-user-id={actorUserId}
          data-charge-ids={charges.map(charge => charge.charge_id).join(',')}
          data-charge-count={String(charges.length)}
        >
          <button
            type='button'
            onClick={onReload}
          >
            Reload charges
          </button>
          <button
            type='button'
            onClick={() => {
              onReload()
              onReload()
            }}
          >
            Reload charges twice
          </button>
        </div>
      ),
    }) as unknown as typeof import('../membership-refund-form.tsx'),
)

const fakeCharge = {
  charge_id: 'ch_abc',
  payment_intent_id: null,
  invoice_id: 'in_abc',
  amount: { amount: 1000, currency: 'usd' },
  amount_refunded: { amount: 0, currency: 'usd' },
  created_at: '2026-01-01T00:00:00.000Z',
  description: null,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(resolvePromise => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe('MembershipRefundPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each([true, false])('warns before close only for pending cancellation %s', async pending => {
    mockFetchRefundableCharges
      .mockResolvedValueOnce({
        charges: [],
        operations: [
          {
            id: 'op',
            amount: { amount: 1200, currency: 'usd' },
            requested_at: '2026-07-01T12:00:00.000Z',
            cancellation_pending: pending,
            stopped: true,
          },
        ],
      })
      .mockResolvedValueOnce({ charges: [], operations: [] })
    mockClose.mockResolvedValueOnce(undefined)
    render(
      <MembershipRefundPanel
        actorUserId='admin'
        userId='member'
      />,
    )
    expect(await screen.findByText(/This refund has stopped/)).toBeVisible()
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' })
    fireEvent.click(await screen.findByRole('option', { name: 'Lost dispute' }))
    expect(Boolean(screen.queryByText(/may still be billed/))).toBe(pending)
    expect(mockClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close refund' }))
    await waitFor(() => expect(mockClose).toHaveBeenCalledWith('op', 'lost_dispute'))
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull())
    expect(screen.getByText('Membership Refunds')).toHaveFocus()
  })

  it.each([true, false])(
    'keeps the other stopped refund on reload failure (invoice failure %s)',
    async invoiceFailure => {
      const operation = {
        amount: { amount: 1200, currency: 'usd' },
        requested_at: '2026-07-01T12:00:00.000Z',
        cancellation_pending: true,
        stopped: true,
      }
      mockFetchRefundableCharges
        .mockResolvedValueOnce({
          charges: [],
          charges_error_code: invoiceFailure ? 'REFUND_CHARGES_UNAVAILABLE' : undefined,
          operations: [
            { ...operation, id: 'first' },
            { ...operation, id: 'second' },
          ],
        })
        .mockRejectedValueOnce(new Error('Offline'))
        .mockResolvedValueOnce({ charges: [], operations: [] })
      mockClose.mockResolvedValueOnce(undefined)
      render(
        <MembershipRefundPanel
          actorUserId='admin'
          userId='member'
        />,
      )
      const forms = await screen.findAllByRole('combobox')
      expect(screen.queryByText('Could not load refundable charges.') !== null).toBe(invoiceFailure)
      fireEvent.keyDown(forms[0]!, { key: 'ArrowDown' })
      fireEvent.click(await screen.findByRole('option', { name: 'Lost dispute' }))
      expect(screen.getAllByText(/may still be billed/)).toHaveLength(2)
      fireEvent.click(screen.getAllByRole('button', { name: 'Close refund' })[0]!)
      await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(1))
      expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' })
      fireEvent.click(await screen.findByRole('option', { name: 'Lost dispute' }))
      fireEvent.click(screen.getByRole('button', { name: 'Close refund' }))
      await waitFor(() => expect(mockClose).toHaveBeenLastCalledWith('second', 'lost_dispute'))
    },
  )

  it('shows loading state initially while fetching', () => {
    mockFetchRefundableCharges.mockReturnValue(new Promise(() => {}))
    render(
      <MembershipRefundPanel
        actorUserId='admin-1'
        userId='user-1'
      />,
    )
    expect(screen.getByText(/Loading charges/)).toBeInTheDocument()
  })

  it('renders the refund form when charges are available', async () => {
    mockFetchRefundableCharges.mockResolvedValue({ operations: [], charges: [fakeCharge] })
    const { container } = render(
      <MembershipRefundPanel
        actorUserId='admin-1'
        userId='user-1'
      />,
    )
    await waitFor(() => {
      const stub = container.querySelector('[data-pw="membership-refund-form-stub"]')
      expect(stub).not.toBeNull()
      expect(stub?.getAttribute('data-user-id')).toBe('user-1')
      expect(stub?.getAttribute('data-actor-user-id')).toBe('admin-1')
      expect(stub?.getAttribute('data-charge-count')).toBe('1')
    })
  })

  it.each(['empty', 'failed'])('mounts the form when the list is %s', async status => {
    if (status === 'failed')
      mockFetchRefundableCharges.mockRejectedValue(new Error('Network error'))
    else mockFetchRefundableCharges.mockResolvedValue({ operations: [], charges: [] })
    const { container } = render(
      <MembershipRefundPanel
        actorUserId='admin-1'
        userId='user-1'
      />,
    )
    await waitFor(() => {
      expect(container.querySelector('[data-charge-count="0"]')).not.toBeNull()
    })
  })

  it('does not show charges from a previous user whose request finishes late', async () => {
    const previousUser = deferred<{ operations: never[]; charges: (typeof fakeCharge)[] }>()
    const currentUser = deferred<{ operations: never[]; charges: (typeof fakeCharge)[] }>()
    mockFetchRefundableCharges
      .mockReturnValueOnce(previousUser.promise)
      .mockReturnValueOnce(currentUser.promise)

    const { container, rerender } = render(
      <MembershipRefundPanel
        actorUserId='admin-1'
        userId='user-1'
      />,
    )
    rerender(
      <MembershipRefundPanel
        actorUserId='admin-1'
        userId='user-2'
      />,
    )

    await act(async () => {
      currentUser.resolve({ operations: [], charges: [{ ...fakeCharge, charge_id: 'ch_current' }] })
    })
    expect(container.querySelector('[data-user-id="user-2"]')).not.toBeNull()

    await act(async () => {
      previousUser.resolve({
        operations: [],
        charges: [{ ...fakeCharge, charge_id: 'ch_previous' }],
      })
    })
    expect(container.querySelector('[data-user-id="user-2"]')).not.toBeNull()
  })

  it('keeps the newest reload result when an earlier reload finishes late', async () => {
    const initial = deferred<{ operations: never[]; charges: (typeof fakeCharge)[] }>()
    const earlierReload = deferred<{ operations: never[]; charges: (typeof fakeCharge)[] }>()
    const latestReload = deferred<{ operations: never[]; charges: (typeof fakeCharge)[] }>()
    mockFetchRefundableCharges
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(earlierReload.promise)
      .mockReturnValueOnce(latestReload.promise)

    const { container } = render(
      <MembershipRefundPanel
        actorUserId='admin-1'
        userId='user-1'
      />,
    )
    await act(async () => {
      initial.resolve({ operations: [], charges: [fakeCharge] })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Reload charges twice' }))
    await act(async () => {
      latestReload.resolve({ operations: [], charges: [{ ...fakeCharge, charge_id: 'ch_latest' }] })
    })
    expect(container.querySelector('[data-charge-ids="ch_latest"]')).not.toBeNull()

    await act(async () => {
      earlierReload.resolve({
        operations: [],
        charges: [{ ...fakeCharge, charge_id: 'ch_earlier' }],
      })
    })
    expect(container.querySelector('[data-charge-ids="ch_latest"]')).not.toBeNull()
  })
})
