import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { CopyrightStaffFormReview } from './copyright-staff-case-form-review'

type FormReview = NonNullable<CopyrightStaffQueueItem['form_review']>

const noopSubmit = () => undefined

function renderFormReview(formReview: FormReview) {
  return render(
    <CopyrightStaffFormReview
      canSubmit
      formReview={formReview}
      pending={false}
      rationale='Reviewed.'
      submit={noopSubmit}
    />,
  )
}

describe('CopyrightStaffFormReview', () => {
  it.each([
    ['signed_in_form', 'Source: Signed-in form.'],
    ['guest_form', 'Source: Guest form.'],
    ['email', 'Source: Email.'],
    ['staff', 'Source: Staff.'],
    ['unknown_source_code', 'Source: Other source.'],
  ])('renders a human label for source_kind=%s without raw codes', (sourceKind, expected) => {
    const { container } = renderFormReview({
      intake_id: 'intake-1',
      source_kind: sourceKind,
      screening: null,
      review: null,
    })

    expect(screen.getByText(expected)).toBeVisible()
    expect(container).not.toHaveTextContent(sourceKind)
  })

  it.each([
    ['not_obviously_invalid', 'Looks complete.', 'Agent: Not obviously invalid. Looks complete.'],
    ['invalid_or_spam', 'Likely spam.', 'Agent: Invalid or spam. Likely spam.'],
    ['unexpected_recommendation', null, 'Agent: No recommendation.'],
  ])(
    'renders a human label for screening recommendation=%s without raw codes',
    (recommendation, rationale, expected) => {
      const { container } = renderFormReview({
        intake_id: 'intake-1',
        source_kind: 'guest_form',
        screening: {
          attempt_id: 'attempt-1',
          state: 'completed',
          recommendation,
          rationale,
          guidance: null,
        },
        review: null,
      })

      expect(screen.getByText(expected)).toBeVisible()
      expect(container).not.toHaveTextContent(recommendation)
    },
  )

  it.each([
    ['pending', false, 'Screening status: Pending. Moderator review required.'],
    ['failed', false, 'Screening status: Failed. Moderator review required.'],
    ['pending', true, 'Screening status: Pending.'],
    ['failed', true, 'Screening status: Failed.'],
  ] as const)(
    'renders localized screening state=%s (reviewed=%s) cleanly',
    (state, reviewed, expected) => {
      renderFormReview({
        intake_id: 'intake-1',
        source_kind: 'guest_form',
        screening: {
          attempt_id: 'attempt-1',
          state,
          recommendation: null,
          rationale: null,
          guidance: null,
        },
        review: reviewed
          ? {
              is_accepted: true,
              reviewed_at: '2026-09-01T10:00:00.000Z',
              reviewed_by_id: 'mod-1',
            }
          : null,
      })

      expect(screen.getByText(expected)).toBeVisible()
    },
  )
})
