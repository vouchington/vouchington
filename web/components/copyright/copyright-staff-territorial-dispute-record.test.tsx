import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import type { CopyrightStaffEuDisputeSettlement } from '@/types/copyright-territorial'
import { CopyrightStaffTerritorialSettlementRecord } from './copyright-staff-territorial-dispute-record'

function PendingSettlementRecord({
  referral,
  deferred,
}: {
  referral: CopyrightStaffEuDisputeSettlement
  deferred: PromiseWithResolvers<void>
}) {
  const [pending, setPending] = useState(false)
  return (
    <CopyrightStaffTerritorialSettlementRecord
      item={makeCopyrightStaffQueueItem({ id: 'notice-1', jurisdiction: 'eu_dsa' })}
      onReview={() => {
        setPending(true)
        void deferred.promise.catch(() => undefined).finally(() => setPending(false))
      }}
      pending={pending}
      referral={referral}
    />
  )
}

const baseReferral: CopyrightStaffEuDisputeSettlement = {
  id: 'referral-1',
  body_name: 'Independent dispute body',
  referred_at: '2026-09-01T10:00:00Z',
  referred_by_party: 'notifier',
  referred_by_id: null,
  outcome: null,
}

describe('CopyrightStaffTerritorialSettlementRecord', () => {
  it('renders localized party role and falls back cleanly on unknown dispute outcomes', () => {
    const { container } = render(
      <CopyrightStaffTerritorialSettlementRecord
        item={makeCopyrightStaffQueueItem({ id: 'notice-1', jurisdiction: 'eu_dsa' })}
        onReview={() => undefined}
        pending={false}
        referral={{
          ...baseReferral,
          id: 'referral-unknown',
          outcome: {
            result: 'unexpected_settlement_code',
            decided_at: '2026-09-02T10:00:00Z',
            implemented_at: null,
          },
        }}
      />,
    )

    expect(screen.getByText('Outcome: Other outcome')).toBeVisible()
    expect(screen.getByText(/by Notifier$/)).toBeVisible()
    expect(container).not.toHaveTextContent('unexpected_settlement_code')
  })

  it('locks outcome fields while saving and restores them with values after failure', async () => {
    const deferred = Promise.withResolvers<void>()
    render(
      <PendingSettlementRecord
        referral={baseReferral}
        deferred={deferred}
      />,
    )

    const result = screen.getByRole('combobox', { name: 'Body outcome' })
    const decidedAt = screen.getByLabelText('Outcome date')
    const submit = screen.getByRole('button', { name: 'Record outcome' })

    fireEvent.click(result)
    fireEvent.click(screen.getByRole('option', { name: 'Decided for the recipient' }))
    fireEvent.change(decidedAt, { target: { value: '2026-09-05T14:00' } })
    fireEvent.click(submit)

    await waitFor(() => expect(submit).toBeDisabled())
    expect(result).toBeDisabled()
    expect(decidedAt).toBeDisabled()

    await act(async () => deferred.reject(new Error('Save failed')))

    await waitFor(() => expect(submit).toBeEnabled())
    expect(result).toBeEnabled()
    expect(decidedAt).toBeEnabled()
    expect(result).toHaveTextContent('Decided for the recipient')
    expect(decidedAt).toHaveValue('2026-09-05T14:00')
  })

  it('locks implementation date while saving and restores it with its value after failure', async () => {
    const deferred = Promise.withResolvers<void>()
    render(
      <PendingSettlementRecord
        referral={{
          ...baseReferral,
          outcome: {
            result: 'decided_for_recipient',
            decided_at: '2026-09-02T10:00:00Z',
            implemented_at: null,
          },
        }}
        deferred={deferred}
      />,
    )

    const implementedAt = screen.getByLabelText('Implementation date')
    const submit = screen.getByRole('button', { name: 'Record implementation' })

    fireEvent.change(implementedAt, { target: { value: '2026-09-06T09:30' } })
    fireEvent.click(submit)

    await waitFor(() => expect(submit).toBeDisabled())
    expect(implementedAt).toBeDisabled()

    await act(async () => deferred.reject(new Error('Save failed')))

    await waitFor(() => expect(submit).toBeEnabled())
    expect(implementedAt).toBeEnabled()
    expect(implementedAt).toHaveValue('2026-09-06T09:30')
  })
})
