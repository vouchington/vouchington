import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import {
  CopyrightStaffComplaint,
  CopyrightStaffCorrespondence,
} from './copyright-staff-case-detail'

const LONG_HOSTED_URL = 'https://voucha.ai/discussion/019f0000-0000-7000-8000-000000000001'
const SHA256_HEX = 'a'.repeat(64)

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

describe('CopyrightStaffComplaint', () => {
  it('wraps long URLs, contact text, and SHA-256 hashes on narrow viewports', () => {
    const notice = makeCopyrightStaffQueueItem({
      work_description: `Photograph at ${LONG_HOSTED_URL}`,
      targets: [
        {
          id: 'target-1',
          placement_key: 'image-placement:1',
          placement_revision: 1,
          image_id: 'image-1',
          surface: 'post-image',
          provenance: null,
          hosted_use_url: LONG_HOSTED_URL,
        },
      ],
      evidence: [
        {
          id: 'evidence-1',
          submission_id: 'submission-1',
          mime_type: 'image/png',
          byte_size: 4096,
          sha256: SHA256_HEX,
        },
      ],
    })

    render(<CopyrightStaffComplaint notice={notice} />)

    expect(screen.getByText(`Photograph at ${LONG_HOSTED_URL}`)).toHaveClass(
      '[overflow-wrap:anywhere]',
    )
    expect(screen.getByText(/claimant@example\.test/)).toHaveClass('[overflow-wrap:anywhere]')
    expect(screen.getByText(new RegExp(`Post image · ${LONG_HOSTED_URL}`))).toHaveClass(
      '[overflow-wrap:anywhere]',
    )
    expect(screen.getByText(new RegExp(SHA256_HEX))).toHaveClass('[overflow-wrap:anywhere]')
  })
})
