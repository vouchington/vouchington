import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AnnualPenaltyReviews } from './annual-penalty-reviews'

function makePenalty(id: string) {
  return {
    id,
    user_id: `user-${id}`,
    user_username: id,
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
    reason: 'voting_ring',
    review_due_at: '2025-01-01T00:00:00Z',
  }
}

describe('AnnualPenaltyReviews focus', () => {
  it('moves to the next penalty after a review, then to the empty message', async () => {
    let due = [makePenalty('first'), makePenalty('second')]
    const readDue = async () => ({
      results: due,
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
    const settle = async (id: string) => {
      due = due.filter(penalty => penalty.id !== id)
    }
    render(
      <AnnualPenaltyReviews
        excludedIds={new Set()}
        initialDuePage={{
          results: due,
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
        getDue={readDue}
        review={settle}
        revoke={settle}
        reconcile={async () => true}
      />,
    )
    const press = (name: string) => {
      const button = screen.getAllByRole('button', { name })[0]!
      button.focus()
      fireEvent.click(button)
    }

    press('Revoke')
    press('Confirm revoke')
    await waitFor(() => {
      expect(screen.getByText('second').closest('li')).toHaveFocus()
    })
    expect(screen.queryByText('first')).not.toBeInTheDocument()

    press('Revoke')
    press('Confirm revoke')
    await waitFor(() => {
      expect(document.querySelector('[data-focus-fallback]')).toHaveFocus()
    })
  })
})
