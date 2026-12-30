import '@/test-helpers/next-navigation.mock-support'
import { act, configure, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { decideCopyrightTerritorialNotice } from '@/lib/api/client/copyright-territorial-decisions'
import {
  resolveCopyrightNoticeTargets,
  type CopyrightNoticeResolvedTarget,
} from '@/lib/api/client/copyright-notice-targets'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { CopyrightStaffTerritorialDecision } from './copyright-staff-territorial-decision'
import type { SubmitReview } from './copyright-staff-review-buttons'

configure({ testIdAttribute: 'data-pw' })

vi.mock(import('@/lib/api/client/copyright-territorial-decisions'), () => ({
  decideCopyrightTerritorialNotice: vi.fn<VitestLooseMock>(),
  recordCopyrightTerritorialAcknowledgmentFailure: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/copyright-notice-targets'), async importOriginal => ({
  ...(await importOriginal()),
  resolveCopyrightNoticeTargets: vi.fn<typeof resolveCopyrightNoticeTargets>(),
}))

const mockDecision = vi.mocked(decideCopyrightTerritorialNotice)
const mockResolve = vi.mocked(resolveCopyrightNoticeTargets)
const post: CopyrightNoticeResolvedTarget = {
  surface: 'post-image',
  post_id: 'post-1',
  image_id: 'image-1',
  target_url: 'https://voucha.ai/discussion/post-1',
  order_index: 0,
  caption: 'Photograph',
}
const profile: CopyrightNoticeResolvedTarget = {
  surface: 'user-profile-image',
  user_id: 'user-1',
  image_id: 'image-2',
  target_url: 'https://voucha.ai/users/user-1',
  order_index: 1,
  caption: 'Avatar',
}

function item(overrides: Partial<CopyrightStaffQueueItem> = {}): CopyrightStaffQueueItem {
  return makeCopyrightStaffQueueItem({
    jurisdiction: 'eu_dsa',
    reasons: ['territorial_notice_review'],
    territorial: {
      hosted_use_url: post.target_url,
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
      complaint_count: 0,
      dispute_settlement_count: 0,
      decision: null,
    },
    ...overrides,
  })
}

function fillText() {
  fireEvent.change(screen.getByLabelText('Internal rationale'), {
    target: { value: 'Reviewed work and URL.' },
  })
  fireEvent.change(
    screen.getByLabelText('Why we decided this (sent to the poster and the notifier)'),
    {
      target: { value: 'This photograph matches the notified work.' },
    },
  )
}

describe('territorial staff decision', () => {
  beforeEach(() => vi.clearAllMocks())

  it('requires both explanations and omits targets for No action', async () => {
    const onReview = vi.fn<SubmitReview>()
    render(
      <CopyrightStaffTerritorialDecision
        item={item()}
        pending={false}
        onReview={onReview}
      />,
    )
    const button = screen.getByRole('button', { name: 'Record decision' })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Internal rationale'), { target: { value: 'Review' } })
    expect(button).toBeDisabled()
    fireEvent.change(
      screen.getByLabelText('Why we decided this (sent to the poster and the notifier)'),
      {
        target: { value: 'No restriction is warranted.' },
      },
    )
    expect(button).toBeEnabled()
    fireEvent.click(button)
    await onReview.mock.calls[0]![0]()
    expect(mockDecision).toHaveBeenCalledWith('eu_dsa', 'case-test', {
      text: 'Review',
      publicExplanation: 'No restriction is warranted.',
      outcome: 'no_action',
    })
  })

  it('requires a post-image selection and sends the closed EU restrict target', async () => {
    mockResolve.mockResolvedValue([profile, post])
    const onReview = vi.fn<SubmitReview>()
    render(
      <CopyrightStaffTerritorialDecision
        item={item()}
        pending={false}
        onReview={onReview}
      />,
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Restrict' }))
    fillText()
    expect(screen.getByLabelText('Hosted use URL')).toHaveValue(post.target_url)
    expect(screen.getByRole('button', { name: 'Record decision' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    expect(await screen.findByLabelText('Hosted image 1: Photograph')).toBeInTheDocument()
    expect(screen.queryByText('Avatar')).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Hosted image 1: Photograph'))
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }))
    await onReview.mock.calls[0]![0]()
    expect(mockDecision).toHaveBeenCalledWith('eu_dsa', 'case-test', {
      text: 'Reviewed work and URL.',
      publicExplanation: 'This photograph matches the notified work.',
      outcome: 'restrict',
      targets: [
        {
          surface: 'post-image',
          post_id: 'post-1',
          image_id: 'image-1',
          target_url: post.target_url,
        },
      ],
    })
  })

  it('keeps the selected image when a lookup finishes during a failed decision', async () => {
    const lookup = Promise.withResolvers<CopyrightNoticeResolvedTarget[]>()
    const decision = Promise.withResolvers<never>()
    mockResolve.mockResolvedValueOnce([post]).mockReturnValueOnce(lookup.promise)
    mockDecision.mockReturnValueOnce(decision.promise)
    const onReview = vi.fn<SubmitReview>()
    const review = (pending: boolean) => (
      <CopyrightStaffTerritorialDecision
        item={item()}
        pending={pending}
        onReview={onReview}
      />
    )
    const { rerender } = render(review(false))
    fireEvent.click(screen.getByRole('radio', { name: 'Restrict' }))
    fillText()
    const find = screen.getByRole('button', { name: 'Find hosted material' })
    fireEvent.click(find)
    fireEvent.click(await screen.findByLabelText('Hosted image 1: Photograph'))
    fireEvent.click(find)
    expect(mockResolve).toHaveBeenCalledTimes(2)
    const submit = screen.getByRole('button', { name: 'Record decision' })
    fireEvent.click(submit)
    const onFailure = vi.fn<(error: unknown) => void>()
    const save = onReview.mock.calls[0]![0]().catch(onFailure)
    rerender(review(true))
    await act(async () =>
      lookup.resolve([{ ...post, image_id: 'replacement', caption: 'Replacement' }]),
    )
    decision.reject(new Error('Save failed'))
    await save
    expect(onFailure).toHaveBeenCalledOnce()
    rerender(review(false))

    expect(screen.getByRole('checkbox', { name: /Photograph/ })).toBeChecked()
    expect(submit).toBeEnabled()
    expect(find).toBeEnabled()

    mockResolve.mockResolvedValueOnce([{ ...post, caption: 'Updated photograph' }])
    fireEvent.click(find)
    expect(await screen.findByRole('checkbox', { name: /Updated photograph/ })).not.toBeChecked()
    expect(submit).toBeDisabled()
  })

  it('offers only Restrict after a complaint reopens the notice and posts to UK reviews', async () => {
    const onReview = vi.fn<SubmitReview>()
    const uk = item({
      jurisdiction: 'uk',
      territorial: { ...item().territorial!, reopened_at: '2026-10-04T00:00:00Z' },
    })
    render(
      <CopyrightStaffTerritorialDecision
        item={uk}
        pending={false}
        onReview={onReview}
      />,
    )
    expect(screen.getByText(/complaint was upheld/i)).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'No action' })).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Restrict' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Record decision' })).toBeDisabled()
  })

  it('keeps text after an attempted action and disables submission while pending', () => {
    const onReview = vi.fn<SubmitReview>()
    const { rerender } = render(
      <CopyrightStaffTerritorialDecision
        item={item()}
        pending={false}
        onReview={onReview}
      />,
    )
    fillText()
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }))
    expect(onReview).toHaveBeenCalledOnce()
    rerender(
      <CopyrightStaffTerritorialDecision
        item={item()}
        pending
        onReview={onReview}
      />,
    )
    expect(screen.getByLabelText('Internal rationale')).toHaveValue('Reviewed work and URL.')
    expect(
      screen.getByLabelText('Why we decided this (sent to the poster and the notifier)'),
    ).toHaveValue('This photograph matches the notified work.')
    expect(screen.getByRole('button', { name: 'Record decision' })).toBeDisabled()
  })

  it('stops the restrict selection at the 50-image decision ceiling', async () => {
    const many: CopyrightNoticeResolvedTarget[] = Array.from({ length: 51 }, (_, index) => ({
      ...post,
      image_id: `image-${index + 1}`,
      order_index: index,
      caption: `Image ${index + 1}`,
    }))
    mockResolve.mockResolvedValue(many)
    render(
      <CopyrightStaffTerritorialDecision
        item={item()}
        pending={false}
        onReview={vi.fn<SubmitReview>()}
      />,
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Restrict' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    expect(await screen.findByLabelText('Hosted image 51: Image 51')).toBeEnabled()
    for (let index = 1; index <= 50; index += 1) {
      fireEvent.click(screen.getByLabelText(`Hosted image ${index}: Image ${index}`))
    }
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(50)
    expect(screen.getByRole('checkbox', { name: /Image 51/ })).toBeDisabled()
  })
})
