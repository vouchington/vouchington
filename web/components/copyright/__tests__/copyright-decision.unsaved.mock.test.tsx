import { fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { resolveCopyrightNoticeTargets } from '@/lib/api/client/copyright-notice-targets'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { makeCopyrightEmailIntake } from '@/test-helpers/components/copyright/copyright-email-review'
import { createCopyrightEmailApprovalDraft } from '../copyright-email-approval-model'
import { createCopyrightEmailCorrespondenceDraft } from '../copyright-email-correspondence-model'
import { CopyrightEmailReviewDetail } from '../copyright-email-review-detail'
import { CopyrightStaffTerritorialComplaintReview } from '../copyright-staff-territorial-complaint-review'
import { CopyrightStaffTerritorialDecision } from '../copyright-staff-territorial-decision'

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('@/lib/api/client/copyright-notice-targets'), async importOriginal => ({
  ...(await importOriginal()),
  resolveCopyrightNoticeTargets: vi.fn<typeof resolveCopyrightNoticeTargets>(),
}))

const item = makeCopyrightStaffQueueItem({
  jurisdiction: 'eu_dsa',
  territorial: {
    hosted_use_url: 'https://voucha.ai/discussion/post-1',
    grounds: 'The photograph is reproduced.',
    notifier: { name: 'Notifier', email: 'notifier@example.test' },
    acknowledgment: {
      attempt_count: 0,
      last_attempt_at: null,
      acknowledged_at: null,
      exhausted_at: null,
      escalated: false,
    },
    reopened_at: null,
    complaint_count: 1,
    dispute_settlement_count: 0,
    decision: null,
  },
})
const complaint = {
  id: 'complaint-1',
  filed_by: 'poster' as const,
  submitted_by_id: 'poster-1',
  received_at: '2026-09-02T10:00:00Z',
  explanation: 'I have permission.',
  informed_at: '2026-09-01T10:00:00Z',
  window_ends_at: '2027-03-01T10:00:00Z',
  decision: null,
}

async function selectImage() {
  vi.mocked(resolveCopyrightNoticeTargets).mockResolvedValueOnce([
    {
      surface: 'post-image',
      post_id: 'post-1',
      image_id: 'image-1',
      target_url: item.territorial!.hosted_use_url,
      order_index: 0,
      caption: 'Photograph',
    },
  ])
  renderWithSiteLink(
    <CopyrightStaffTerritorialDecision
      item={item}
      pending={false}
      onReview={() => undefined}
    />,
  )
  fireEvent.click(screen.getByRole('radio', { name: 'Restrict' }))
  fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
  const image = await screen.findByLabelText('Hosted image 1: Photograph')
  fireEvent.click(image)
  return image
}

describe('copyright decisions', () => {
  it('asks about an image selected from the prefilled link until it is deselected', async () => {
    const image = await selectImage()
    expect(asksThenStays()).toBe(true)
    fireEvent.click(image)
    expect(asksThenStays()).toBe(false)
  })

  it('asks about retained images only when the decision would send them', async () => {
    await selectImage()
    fireEvent.click(screen.getByRole('radio', { name: 'No action' }))
    expect(asksThenStays()).toBe(false)
    typeInto('Internal rationale', 'Reviewed')
    expect(asksThenStays()).toBe(true)
    typeInto('Internal rationale', '')
    fireEvent.click(screen.getByRole('radio', { name: 'Restrict' }))
    expect(asksThenStays()).toBe(true)
  })

  it('asks only while the prefilled hosted use URL is edited', () => {
    renderWithSiteLink(
      <CopyrightStaffTerritorialDecision
        item={item}
        pending={false}
        onReview={() => undefined}
      />,
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Restrict' }))
    expect(asksThenStays()).toBe(false)
    typeInto('Hosted use URL', 'https://voucha.ai/discussion/post-2')
    expect(asksThenStays()).toBe(true)
    typeInto('Hosted use URL', item.territorial!.hosted_use_url)
    expect(asksThenStays()).toBe(false)
    typeInto('Hosted use URL', '')
    expect(asksThenStays()).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'No action' }))
    expect(asksThenStays()).toBe(false)
    fireEvent.click(screen.getByRole('radio', { name: 'Restrict' }))
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a territorial decision until the case no longer needs one', () => {
    function DecisionReview() {
      const [submitted, setSubmitted] = useState(false)
      const decision = submitted
        ? {
            id: 'decision-1',
            outcome: 'no_action' as const,
            decided_at: '2026-09-02T10:00:00Z',
            rationale: 'Reviewed',
            public_explanation: 'Permitted',
          }
        : null
      return (
        <CopyrightStaffTerritorialDecision
          item={{ ...item, territorial: { ...item.territorial!, decision } }}
          pending={false}
          onReview={() => setSubmitted(true)}
        />
      )
    }
    renderWithSiteLink(<DecisionReview />)
    typeInto('Internal rationale', 'Reviewed')
    expect(asksThenStays()).toBe(true)
    typeInto('Internal rationale', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Internal rationale', 'Reviewed')
    typeInto(/Why we decided this/, 'Permitted')
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }))
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a complaint rationale only while it is typed', () => {
    renderWithSiteLink(
      <CopyrightStaffTerritorialComplaintReview
        complaint={complaint}
        item={item}
        pending={false}
        onReview={() => undefined}
      />,
    )
    typeInto('Rationale for the complainant', 'Kept')
    expect(asksThenStays()).toBe(true)
    typeInto('Rationale for the complainant', '')
    expect(asksThenStays()).toBe(false)
  })

  it('asks about email review text, but not about the seeded draft', () => {
    const detail = makeCopyrightEmailIntake()
    const detailView = (rationale: string) => (
      <CopyrightEmailReviewDetail
        detail={detail}
        draft={createCopyrightEmailApprovalDraft(detail.recommendation?.structured_output)}
        loading={false}
        rationale={rationale}
        manualFallbackReason=''
        replyEmail=''
        correspondenceDraft={createCopyrightEmailCorrespondenceDraft()}
        onChangeDraft={() => undefined}
        onChangeRationale={() => undefined}
        onChangeManualFallbackReason={() => undefined}
        onChangeReplyEmail={() => undefined}
        onChangeCorrespondenceDraft={() => undefined}
        onApproveInitial={() => undefined}
        onRejectInitial={() => undefined}
        onRequestInformation={() => undefined}
        onAdmitCorrespondence={() => undefined}
        onRejectCorrespondence={() => undefined}
        onAssociateWithNotice={() => undefined}
      />
    )
    const clean = renderWithSiteLink(detailView(''))
    expect(asksThenStays()).toBe(false)
    typeInto('Information request message', 'Which work?')
    expect(asksThenStays()).toBe(true)
    typeInto('Information request message', '')
    expect(asksThenStays()).toBe(false)
    clean.unmount()
    renderWithSiteLink(detailView('Verified'))
    expect(screen.getByLabelText('Review rationale')).toHaveValue('Verified')
    expect(asksThenStays()).toBe(true)
  })
})
