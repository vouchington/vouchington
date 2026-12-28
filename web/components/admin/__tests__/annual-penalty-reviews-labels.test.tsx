import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AnnualPenaltyReviews } from '../annual-penalty-reviews'
import type { DuePenalty } from '../use-annual-penalty-reviews'

function makeDuePenalty(id: string, overrides: Partial<DuePenalty> = {}): DuePenalty {
  return {
    id,
    user_id: `user-${id}`,
    user_username: `user-${id}`,
    user_display_name: null,
    user_is_deleted: false,
    creator_username: null,
    creator_display_name: null,
    creator_is_deleted: null,
    revoker_username: null,
    revoker_display_name: null,
    revoker_is_deleted: null,
    source_flag_type: null,
    source_flag_id: null,
    created_by_id: null,
    revoked_at: null,
    revoked_by_id: null,
    created_at: '2024-01-01T00:00:00Z',
    reason: 'mass_report_campaign',
    review_due_at: '2025-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('AnnualPenaltyReviews labels', () => {
  it('names the reason, and named, unnamed, and deleted targets accurately', () => {
    const due = [
      makeDuePenalty('named', { user_username: 'alice', user_display_name: 'Alice' }),
      makeDuePenalty('unnamed', {
        user_username: null,
        user_display_name: null,
        user_is_deleted: false,
      }),
      makeDuePenalty('deleted', {
        user_username: null,
        user_display_name: null,
        user_is_deleted: true,
      }),
    ]
    const page = {
      results: due,
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    }
    render(
      <AnnualPenaltyReviews
        excludedIds={new Set()}
        initialDuePage={page}
        getDue={async () => page}
        review={async () => undefined}
        revoke={async () => undefined}
        reconcile={async () => true}
      />,
    )

    expect(screen.getByRole('link', { name: 'Alice' })).toHaveAttribute('href', '/user/alice')
    expect(screen.getByText('Unnamed user')).toBeInTheDocument()
    expect(screen.getAllByText('Mass report campaign')).toHaveLength(due.length)
    expect(screen.getByText('Deleted user')).toBeInTheDocument()
  })
})
