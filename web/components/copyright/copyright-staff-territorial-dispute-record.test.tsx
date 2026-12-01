import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { CopyrightStaffTerritorialSettlementRecord } from './copyright-staff-territorial-dispute-record'

describe('CopyrightStaffTerritorialSettlementRecord', () => {
  it('renders localized party role and falls back cleanly on unknown dispute outcomes', () => {
    const { container } = render(
      <CopyrightStaffTerritorialSettlementRecord
        item={makeCopyrightStaffQueueItem({ id: 'notice-1', jurisdiction: 'eu_dsa' })}
        onReview={() => undefined}
        pending={false}
        referral={{
          id: 'referral-unknown',
          body_name: 'Independent dispute body',
          referred_at: '2026-09-01T10:00:00Z',
          referred_by_party: 'notifier',
          referred_by_id: null,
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
})
