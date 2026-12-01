import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeCopyrightEuParticipantNotice } from '@/test-helpers/api-responses/copyright-eu'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { CopyrightEuNoticeDetail } from './copyright-eu-notice-detail'
import { CopyrightNoticeDetailView } from './copyright-notice-detail'
import { CopyrightNoticeStatements } from './copyright-notice-statements'
import { CopyrightStaffComplaint } from './copyright-staff-case-detail'
import { CopyrightGuestCapabilityRows } from './copyright-staff-guest-capability-rows'
import { CopyrightStaffIntentRecovery } from './copyright-staff-intent-recovery'
import { CopyrightStaffLegalHoldTargetSelector } from './copyright-staff-legal-hold-fields'
import { ReviewButtons } from './copyright-staff-review-buttons'
import { CopyrightStaffStaydownMatches } from './copyright-staff-staydown-matches'

const LONG_NOTICE_ID = '019f0000-0000-7000-8000-000000000001'
const LONG_HOSTED_URL = `https://voucha.ai/discussion/${LONG_NOTICE_ID}`
const LONG_STATEMENT_URL = `https://voucha.ai/copyright/notices/${LONG_NOTICE_ID}/counter-notice.`
const SHA256_HEX = 'a'.repeat(64)

describe('Copyright mobile wrapping at narrow viewports (#7108)', () => {
  it('wraps long URLs inside CopyrightNoticeStatements so /copyright/notices/[id] does not overflow', () => {
    const statementText = `You may submit a counter-notice at ${LONG_STATEMENT_URL}`
    render(
      <CopyrightNoticeStatements
        uiLocale='en-US'
        statements={[
          {
            id: 'statement-1',
            delivery_kind: 'poster_review_notice',
            state: 'sent',
            sent_at: '2026-10-01T12:00:00Z',
            text: statementText,
          },
        ]}
      />,
    )

    const paragraph = screen.getByText(statementText)
    expect(paragraph).toHaveClass('whitespace-pre-wrap', '[overflow-wrap:anywhere]')
  })

  it('breaks long hosted-use URLs and wraps poster action links in CopyrightNoticeDetailView', () => {
    render(
      <CopyrightNoticeDetailView
        uiLocale='en-US'
        notice={{
          id: LONG_NOTICE_ID,
          jurisdiction: 'us_dmca',
          received_at: '2026-01-01T00:00:00.000Z',
          accepted_at: '2026-01-02T00:00:00.000Z',
          provisional_withholding_at: null,
          target_count: 1,
          claimant: { user_id: 'claimant-1', display_name: 'Claimant' },
          targets: [
            {
              id: 'target-1',
              surface: 'post-image',
              hosted_use_url: LONG_HOSTED_URL,
              restriction_status: 'active',
            },
          ],
          timeline: [],
        }}
        responseEligibility={{ viewer_role: 'poster', respondable_target_ids: ['target-1'] }}
      />,
    )

    expect(screen.getByRole('link', { name: LONG_HOSTED_URL })).toHaveClass('break-all')
    expect(screen.getByRole('link', { name: 'Appeal' }).parentElement).toHaveClass('flex-wrap')
  })

  it('breaks long hosted-use URLs and wraps complaint rationale in CopyrightEuNoticeDetail', () => {
    const notice = makeCopyrightEuParticipantNotice({
      eu: {
        complaint: {
          can_submit: false,
          window_ends_at: null,
          request: null,
          decision: {
            staff_disposition: 'maintain',
            rationale: `See ${LONG_STATEMENT_URL}`,
            decided_at: '2026-10-03T12:00:00Z',
          },
        },
      },
    })
    render(
      <CopyrightEuNoticeDetail
        uiLocale='en-US'
        notice={{
          ...notice,
          targets: [
            {
              id: 'target-eu-1',
              surface: 'post-image',
              hosted_use_url: LONG_HOSTED_URL,
              restriction_status: 'active',
            },
          ],
        }}
      />,
    )

    expect(screen.getByRole('link', { name: LONG_HOSTED_URL })).toHaveClass('break-all')
    expect(screen.getByText(`See ${LONG_STATEMENT_URL}`)).toHaveClass(
      'whitespace-pre-wrap',
      '[overflow-wrap:anywhere]',
    )
  })

  it('wraps action button rows and descriptions in ReviewButtons', () => {
    render(
      <ReviewButtons
        pending={false}
        canSubmit
        submit={vi.fn<() => void>()}
        approve={vi.fn<() => Promise<unknown>>()}
        reject={vi.fn<() => Promise<unknown>>()}
        heading='Pending restriction review'
        description={`Review ${LONG_HOSTED_URL}`}
        approveLabel='Confirm restriction'
        rejectLabel='Reverse restriction'
      />,
    )

    const confirmButton = screen.getByRole('button', { name: 'Confirm restriction' })
    expect(confirmButton.parentElement).toHaveClass('flex', 'flex-wrap')
    expect(screen.getByText(`Review ${LONG_HOSTED_URL}`)).toHaveClass('[overflow-wrap:anywhere]')
  })

  it('wraps long URLs and SHA-256 hashes in CopyrightStaffComplaint', () => {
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

  it('wraps active action buttons in CopyrightGuestCapabilityRows', () => {
    render(
      <CopyrightGuestCapabilityRows
        list={{
          status: 'ready',
          rows: [
            {
              id: 'cap-1',
              issued_at: '2026-08-30T12:00:00.000Z',
              issued_by_id: 'staff-1',
              issued_by_username: 'mod',
              expires_at: '2026-09-08T12:00:00.000Z',
              revoked_at: null,
              status: 'active',
            },
          ],
          endCursor: null,
          hasNextPage: false,
          reload: vi.fn<() => void>(),
          loadOlder: vi.fn<() => Promise<void>>(),
        }}
        pending={false}
        onRequest={vi.fn<(id: string) => void>()}
        onRevoke={vi.fn<(id: string) => void>()}
        onLoadOlder={vi.fn<() => void>()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Request information' }).parentElement).toHaveClass(
      'flex',
      'flex-wrap',
    )
  })

  it('wraps recovery rows, staydown rows, and legal-hold target URLs', () => {
    const target = {
      id: 'target-1',
      placement_key: 'image-placement:1',
      placement_revision: 1,
      image_id: 'image-1',
      surface: 'post-image' as const,
      provenance: null,
      hosted_use_url: LONG_HOSTED_URL,
    }
    const notice = makeCopyrightStaffQueueItem({
      targets: [target],
      action_intents: [
        {
          id: 'action-1',
          target_id: target.id,
          action: 'withhold',
          state: 'failed',
          failure_message: 'timeout',
        },
      ],
      staydown_matches: [
        {
          id: 'match-1',
          image_id: 'upload-1',
          registered_image_id: 'registered-1',
          target_id: target.id,
          uploaded_by_id: 'user-1',
          uploaded_by_username: 'poster',
          image_placement: null,
          match_kind: 'exact',
          hamming_distance: 0,
          matched_at: '2026-01-02T00:00:00.000Z',
        },
      ],
    })

    render(
      <>
        <CopyrightStaffIntentRecovery
          notice={notice}
          pending={false}
          submitRecovery={vi.fn<() => void>()}
        />
        <CopyrightStaffStaydownMatches
          notice={notice}
          pending={false}
          submitRecovery={vi.fn<() => void>()}
        />
        <CopyrightStaffLegalHoldTargetSelector
          holdId='hold-1'
          selectedTargetIds={[target.id]}
          setSelectedTargetIds={vi.fn<() => void>()}
          targets={[target]}
        />
      </>,
    )

    expect(screen.getByRole('button', { name: 'Retry' }).parentElement).toHaveClass(
      'flex',
      'flex-wrap',
    )
    expect(screen.getByRole('link', { name: LONG_HOSTED_URL })).toHaveClass('break-all')
    expect(screen.getByRole('button', { name: 'Mark reviewed' }).parentElement).toHaveClass(
      'flex',
      'flex-wrap',
    )
    expect(
      screen.getByRole('link', { name: `Original hosted use: ${LONG_HOSTED_URL}` }),
    ).toHaveClass('break-all')
    expect(screen.getByText(`Target 1: ${LONG_HOSTED_URL}`)).toHaveClass('[overflow-wrap:anywhere]')
  })
})
