import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  listCopyrightReviewQueue,
  replayCopyrightActionIntent,
  replayCopyrightDeliveryIntent,
  reviewCopyrightFormIntake,
} from '@/lib/api/client/copyright-notices'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { CopyrightStaffQueue } from './copyright-staff-queue'

vi.mock(import('@/lib/api/client/copyright-notices'), () => ({
  listCopyrightReviewQueue: vi.fn<VitestLooseMock>(),
  replayCopyrightActionIntent: vi.fn<VitestLooseMock>(),
  replayCopyrightDeliveryIntent: vi.fn<VitestLooseMock>(),
  reviewCopyrightFormIntake: vi.fn<VitestLooseMock>(),
}))

const mockReplayAction = vi.mocked(replayCopyrightActionIntent)
const mockReplayDelivery = vi.mocked(replayCopyrightDeliveryIntent)
const mockList = vi.mocked(listCopyrightReviewQueue)

describe('CopyrightStaffQueue recovery actions', () => {
  const observer = setupInfiniteScrollObserverHarness()

  beforeEach(() => {
    vi.clearAllMocks()
    mockReplayAction.mockResolvedValue(undefined)
    mockReplayDelivery.mockResolvedValue(undefined)
    mockList.mockResolvedValue({
      copyright_notices: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
  })

  it('locks the rationale while recording a review and keeps it for a failed retry', async () => {
    const review = Promise.withResolvers<void>()
    vi.mocked(reviewCopyrightFormIntake).mockReturnValueOnce(review.promise)
    const notice = makeNotice()
    notice.form_review = {
      intake_id: 'intake-1',
      source_kind: 'guest_form',
      screening: null,
      review: null,
    }
    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [notice],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    const field = screen.getByRole('textbox', { name: 'Review rationale' })
    fireEvent.change(field, { target: { value: 'Verified the hosted image' } })
    const approve = screen.getByRole('button', { name: 'Approve intake' })
    fireEvent.click(approve)
    await waitFor(() => expect(field).toHaveAttribute('readonly'))
    expect(approve).toBeDisabled()
    await act(async () => review.reject(new Error('Review refused')))
    await waitFor(() => expect(approve).toBeEnabled())
    expect(field).not.toHaveAttribute('readonly')
    expect(field).toHaveValue('Verified the hosted image')
  })

  // Each retry renders its own queue: a retry keeps every Retry button disabled until its transition
  // settles, so a second click in the same render races that pending state.
  it.each([
    { index: 0, intentId: 'action-intent-123', replay: () => mockReplayAction },
    { index: 1, intentId: 'delivery-intent-123', replay: () => mockReplayDelivery },
  ])(
    'retries failed intent $intentId without a decision rationale',
    async ({ index, intentId, replay }) => {
      render(
        <CopyrightStaffQueue
          data={{
            copyright_notices: [makeNotice()],
            page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
          }}
        />,
      )

      expect(screen.getByText('Failed action')).toBeInTheDocument()
      expect(screen.getByText('Failed delivery')).toBeInTheDocument()
      expect(screen.queryByText(/^Next deadline/)).toBeNull()
      const retries = screen.getAllByRole('button', { name: 'Retry' })
      expect(retries).toHaveLength(2)
      expect(retries[index]).toBeEnabled()

      fireEvent.click(retries[index]!)
      await waitFor(() => {
        expect(replay()).toHaveBeenCalledWith('case-123', intentId)
      })
    },
  )

  it('links each failed media action to its exact hosted use and handles a missing target', () => {
    const notice = makeNotice()
    notice.targets = makeBusyUsStaffCase().targets.toReversed()
    notice.action_intents = [
      { ...notice.action_intents[0]!, target_id: 'target-1' },
      { ...notice.action_intents[0]!, id: 'missing-target-intent', target_id: 'missing-target' },
    ]
    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [notice],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    expect(
      screen.getByRole('link', { name: 'https://voucha.ai/discussion/park-photo' }),
    ).toHaveAttribute('href', 'https://voucha.ai/discussion/park-photo')
    expect(screen.getByText(/Original hosted use unavailable/)).toBeInTheDocument()
    expect(screen.queryByText('missing-target')).toBeNull()
  })

  it('shows whether an emailed information request reached the claimant on the case', () => {
    const notice = makeNotice()
    notice.delivery_intents = [
      {
        id: 'information-request-1',
        delivery_kind: 'staff_information_request',
        channel: 'email',
        state: 'bounced',
        delivery_attempt_count: 1,
      },
    ]
    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [notice],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )

    expect(screen.getByText('Information request 1 emailed to the claimant')).toBeVisible()
    expect(screen.getByText('Bounced')).toBeVisible()
  })

  it('shows territorial controls only for EU and UK cases while preserving US controls', () => {
    const euNotice: CopyrightStaffQueueItem = {
      ...makeNotice(),
      id: 'eu-case',
      jurisdiction: 'eu_dsa',
      reasons: ['territorial_notice_review'],
      territorial: {
        hosted_use_url: 'https://voucha.ai/discussion/garden-photo',
        grounds: 'The post reproduces the photograph.',
        notifier: { name: 'Rights representative', email: 'rights@example.test' },
        acknowledgment: {
          attempt_count: 1,
          last_attempt_at: '2026-10-04T10:00:00Z',
          acknowledged_at: '2026-10-04T10:01:00Z',
          exhausted_at: null,
          escalated: false,
        },
        decision: null,
        reopened_at: null,
        complaint_count: 0,
        dispute_settlement_count: 0,
      },
    }
    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [euNotice, { ...makeNotice(), id: 'us-case' }],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    const euCase = screen.getByRole('heading', { name: /EU DSA ·/ }).closest('article')!
    const usCase = screen.getByRole('heading', { name: /US DMCA ·/ }).closest('article')!
    expect(within(euCase).getByText('EU/UK notice details')).toBeVisible()
    expect(within(euCase).getByText('Territorial notice review')).toBeVisible()
    expect(within(euCase).queryByText('Guest access')).toBeNull()
    expect(within(usCase).getByText('Guest access')).toBeVisible()
    expect(within(usCase).queryByText('EU/UK notice details')).toBeNull()
  })

  it('automatically loads a subsequent page when the staff queue starts empty', async () => {
    mockList.mockResolvedValue({
      copyright_notices: [{ ...makeNotice(), id: 'case-456' }],
      page_info: { has_next_page: false, start_cursor: 'next', end_cursor: 'next' },
    })
    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [],
          page_info: { has_next_page: true, start_cursor: 'first', end_cursor: 'next' },
        }}
      />,
    )

    expect(screen.queryByText('No copyright cases need review.')).not.toBeInTheDocument()
    await act(async () => {
      observer.flushRaf()
      observer.triggerIntersection(true)
    })
    expect(mockList).toHaveBeenCalledWith({ after: 'next' })
    expect(await screen.findByText('Original photograph.')).toBeVisible()
  })
})

function makeNotice(): CopyrightStaffQueueItem {
  return {
    id: 'case-123',
    jurisdiction: 'us_dmca',
    received_at: '2026-01-01T00:00:00.000Z',
    claimant: {
      user_id: null,
      display_name: 'Claimant',
      contact: 'claimant@example.test',
      misuse: null,
    },
    work_description: 'Original photograph.',
    targets: [],
    evidence: [],
    form_review: null,
    restrictions: [],
    appeals: [],
    counter_notices: [],
    legal_holds: [],
    action_intents: [
      {
        id: 'action-intent-123',
        target_id: 'target-1',
        action: 'withhold',
        state: 'failed',
        failure_message: 'Delivery provider unavailable.',
      },
    ],
    delivery_intents: [
      {
        id: 'delivery-intent-123',
        delivery_kind: 'poster_notice',
        channel: 'email',
        state: 'failed',
        delivery_attempt_count: 3,
      },
    ],
    staydown_matches: [],
    staydown_matches_has_more: false,
    email_correspondence: [],
    reasons: ['action_failed', 'delivery_failed'],
    waiting_since: '2026-01-01T00:00:00.000Z',
    next_deadline: null,
  }
}
