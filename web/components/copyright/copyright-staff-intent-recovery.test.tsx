import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { CopyrightStaffIntentRecovery } from './copyright-staff-intent-recovery'

const noopRecovery = () => undefined
const LONG_HOSTED_URL = 'https://voucha.ai/discussion/019f0000-0000-7000-8000-000000000001'

const ALL_DELIVERY_KIND_LABELS: ReadonlyArray<readonly [string, string]> = [
  ['owner_information_notice', 'Owner information notice'],
  ['redress_decision_notice', 'Redress decision notice'],
  ['claimant_receipt', 'Claimant receipt'],
  ['status_update', 'Status update'],
  ['poster_restriction_notice', 'Poster restriction notice'],
  ['poster_review_notice', 'Poster review notice'],
  ['poster_restoration_notice', 'Poster restoration notice'],
  ['claimant_decision_notice', 'Claimant decision notice'],
  ['counter_notice_forwarding', 'Counter-notice forwarding'],
  ['staff_information_request', 'Staff information request'],
  ['email_intake_rejected', 'Email intake rejected notice'],
  ['email_intake_needs_information', 'Email intake information request'],
  ['email_intake_received', 'Email intake receipt'],
  ['unexpected_delivery_kind', 'Case notification'],
]

describe('CopyrightStaffIntentRecovery', () => {
  it('renders human-readable action labels instead of raw action codes', () => {
    const notice = makeCopyrightStaffQueueItem({
      action_intents: [
        {
          id: 'action-1',
          target_id: 'missing-1',
          action: 'withhold',
          state: 'failed',
          failure_message: 'Storage timed out',
        },
        {
          id: 'action-2',
          target_id: 'missing-2',
          action: 'restore',
          state: 'failed',
          failure_message: null,
        },
      ],
    })

    const { container } = render(
      <CopyrightStaffIntentRecovery
        notice={notice}
        pending={false}
        submitRecovery={noopRecovery}
      />,
    )

    expect(screen.getByText(/Media withholding failed: Storage timed out\./)).toBeVisible()
    expect(screen.getByText(/Media restoration failed\./)).toBeVisible()
    expect(container).not.toHaveTextContent('Media withhold failed')
    expect(container).not.toHaveTextContent('Media restore failed')
  })

  it.each(ALL_DELIVERY_KIND_LABELS)(
    'renders localized label for delivery_kind=%s without leaking raw snake_case',
    (deliveryKind, expectedLabel) => {
      const notice = makeCopyrightStaffQueueItem({
        delivery_intents: [
          {
            id: `delivery-${deliveryKind}`,
            delivery_kind: deliveryKind,
            channel: 'in_app',
            state: 'failed',
            delivery_attempt_count: 2,
          },
        ],
      })

      const { container } = render(
        <CopyrightStaffIntentRecovery
          notice={notice}
          pending={false}
          submitRecovery={noopRecovery}
        />,
      )

      expect(screen.getByText(`In-app: ${expectedLabel} failed after 2 attempts.`)).toBeVisible()
      expect(container).not.toHaveTextContent(deliveryKind)
      expect(container).not.toHaveTextContent('in_app')
    },
  )

  it('pluralizes delivery attempt counts and formats bounced deliveries cleanly', () => {
    const notice = makeCopyrightStaffQueueItem({
      delivery_intents: [
        {
          id: 'delivery-single',
          delivery_kind: 'poster_restriction_notice',
          channel: 'email',
          state: 'failed',
          delivery_attempt_count: 1,
        },
        {
          id: 'delivery-bounced',
          delivery_kind: 'claimant_receipt',
          channel: 'email',
          state: 'bounced',
          delivery_attempt_count: 1,
        },
      ],
    })

    const { container } = render(
      <CopyrightStaffIntentRecovery
        notice={notice}
        pending={false}
        submitRecovery={noopRecovery}
      />,
    )

    expect(
      screen.getByText('Email: Poster restriction notice failed after 1 attempt.'),
    ).toBeVisible()
    expect(
      screen.getByText(
        'Email: Claimant receipt bounced. Verify the recipient before another contact.',
      ),
    ).toBeVisible()
    expect(container).not.toHaveTextContent('1 attempts')
    expect(container).not.toHaveTextContent('poster_restriction_notice')
    expect(container).not.toHaveTextContent('claimant_receipt')
  })

  it('wraps failed recovery rows and breaks long hosted-use URLs on narrow viewports', () => {
    const notice = makeCopyrightStaffQueueItem({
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
      action_intents: [
        {
          id: 'action-1',
          target_id: 'target-1',
          action: 'withhold',
          state: 'failed',
          failure_message: 'timeout',
        },
      ],
    })

    render(
      <CopyrightStaffIntentRecovery
        notice={notice}
        pending={false}
        submitRecovery={noopRecovery}
      />,
    )

    expect(screen.getByRole('button', { name: 'Retry' }).parentElement).toHaveClass(
      'flex',
      'flex-wrap',
    )
    expect(screen.getByRole('link', { name: LONG_HOSTED_URL })).toHaveClass('break-all')
  })
})
