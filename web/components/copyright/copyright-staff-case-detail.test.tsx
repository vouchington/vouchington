import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { CopyrightStaffCorrespondence } from './copyright-staff-case-detail'

describe('CopyrightStaffCorrespondence', () => {
  it.each([
    ['complaint', 'Email correspondence: Complaint'],
    ['supplement', 'Email correspondence: Supplement'],
    ['appeal', 'Email correspondence: Appeal'],
    ['counter_notice', 'Email correspondence: Counter-notice'],
    ['withdrawal', 'Email correspondence: Withdrawal'],
    ['court_or_ccb_hold', 'Email correspondence: Court or Copyright Claims Board hold'],
  ] as const)(
    'renders a human label for correspondence kind=%s without raw codes',
    (kind, expected) => {
      const notice = makeCopyrightStaffQueueItem({
        email_correspondence: [
          {
            submission_id: 'sub-1',
            kind,
            action: 'admitted',
            reviewed_at: '2026-09-01T10:00:00.000Z',
          },
        ],
      })

      const { container } = render(<CopyrightStaffCorrespondence notice={notice} />)

      expect(screen.getByRole('heading', { name: expected })).toBeVisible()
      expect(container).not.toHaveTextContent(`Email correspondence: ${kind}`)
    },
  )

  it('falls back cleanly for an unexpected correspondence kind', () => {
    const notice = makeCopyrightStaffQueueItem({
      email_correspondence: [
        {
          submission_id: 'sub-1',
          kind: 'unexpected_kind' as never,
          action: 'rejected',
          reviewed_at: '2026-09-01T10:00:00.000Z',
        },
      ],
    })

    const { container } = render(<CopyrightStaffCorrespondence notice={notice} />)

    expect(
      screen.getByRole('heading', { name: 'Email correspondence: Other correspondence' }),
    ).toBeVisible()
    expect(container).not.toHaveTextContent('unexpected_kind')
  })
})
