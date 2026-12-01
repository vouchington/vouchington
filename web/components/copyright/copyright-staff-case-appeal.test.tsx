import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CopyrightStaffAppealReview } from './copyright-staff-case-appeal'

const noopSubmit = () => undefined

describe('CopyrightStaffAppealReview', () => {
  it.each([
    ['confirm', 'Agent: Confirm restriction. Matches original work.'],
    ['modify', 'Agent: Modify restriction. Narrow to one image.'],
    ['reverse', 'Agent: Reverse restriction. Licensed use.'],
    ['uncertain', 'Agent: Uncertain. Needs human review.'],
    ['unexpected_outcome', 'Agent: No recommendation. Unclear signal.'],
  ])(
    'renders a human-readable appeal recommendation for %s without raw codes',
    (recommendation, expectedSummary) => {
      const rationale = expectedSummary.split('. ').slice(1).join('. ')
      const { container } = render(
        <CopyrightStaffAppealReview
          appeal={{
            submission_id: 'appeal-1',
            reason: 'I created this image.',
            target_ids: ['target-1'],
            recommendation: {
              id: 'rec-1',
              recommendation,
              rationale,
            },
          }}
          canSubmit
          pending={false}
          rationale='Reviewed.'
          restrictions={[
            {
              id: 'restriction-1',
              target_id: 'target-1',
              copyright_notice_submission_id: null,
              imposed_at: '2026-09-01T10:00:00.000Z',
              status: 'confirmed',
            },
          ]}
          submit={noopSubmit}
        />,
      )

      expect(screen.getByText(`I created this image. ${expectedSummary}`)).toBeVisible()
      expect(container).not.toHaveTextContent(`Agent: ${recommendation}`)
    },
  )
})
