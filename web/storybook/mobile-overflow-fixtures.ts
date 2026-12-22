import type { CopyrightNoticeDetail } from '@/types/copyright-notices'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { makeCopyrightEuParticipantNotice } from '@/test-helpers/api-responses/copyright-eu'

export const hostedUrl = `https://voucha.ai/discussion/${'a'.repeat(200)}`
export const digest = 'a'.repeat(64)

const baseEuNotice = makeCopyrightEuParticipantNotice({ canSubmit: false })
const decidedAt = '2026-10-03T12:00:00Z'

export const euNotice: ReturnType<typeof makeCopyrightEuParticipantNotice> = {
  ...baseEuNotice,
  target_count: 1,
  targets: [
    {
      id: 'target-1',
      surface: 'post-image',
      hosted_use_url: hostedUrl,
      restriction_status: 'active',
    },
  ],
  statements: [{ ...baseEuNotice.statements[0]!, text: digest }],
  eu: {
    ...baseEuNotice.eu,
    complaint: {
      ...baseEuNotice.eu.complaint,
      decision: {
        staff_disposition: 'maintain',
        rationale: `Evidence: ${hostedUrl}`,
        decided_at: decidedAt,
      },
    },
  },
}

export const territorialItem = makeCopyrightStaffQueueItem({
  jurisdiction: 'eu_dsa',
  territorial: {
    notifier: { name: null, email: null },
    hosted_use_url: hostedUrl,
    grounds: digest,
    acknowledgment: {
      attempt_count: 1,
      last_attempt_at: decidedAt,
      acknowledged_at: decidedAt,
      exhausted_at: null,
      escalated: false,
    },
    decision: {
      id: 'decision-1',
      outcome: 'restrict',
      decided_at: decidedAt,
      rationale: digest,
      public_explanation: hostedUrl,
    },
    reopened_at: null,
    complaint_count: 0,
    dispute_settlement_count: 0,
  },
})

export const usNotice: CopyrightNoticeDetail = {
  id: 'us-notice',
  jurisdiction: 'us_dmca',
  received_at: '2026-10-01T10:00:00Z',
  accepted_at: decidedAt,
  provisional_withholding_at: null,
  claimant: null,
  target_count: 1,
  targets: euNotice.targets,
  timeline: [],
}
