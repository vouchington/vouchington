import '@/test-helpers/next-navigation.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  listCopyrightReviewQueue,
  replayCopyrightActionIntent,
  reviewCopyrightFormIntake,
} from '@/lib/api/client/copyright-notices'
import onError, { onSuccess } from '@/lib/on-error'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { CopyrightStaffQueue } from '../copyright-staff-queue'

vi.mock(import('@/lib/api/client/copyright-notices'), async importOriginal => ({
  ...(await importOriginal()),
  listCopyrightReviewQueue: vi.fn<VitestLooseMock>(),
  replayCopyrightActionIntent: vi.fn<VitestLooseMock>(),
  reviewCopyrightFormIntake: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/on-error'), async importOriginal => ({
  ...(await importOriginal()),
  default: vi.fn<typeof onError>(),
  onSuccess: vi.fn<typeof onSuccess>(),
}))

const mockList = vi.mocked(listCopyrightReviewQueue)
const mockReplayAction = vi.mocked(replayCopyrightActionIntent)
const mockReviewFormIntake = vi.mocked(reviewCopyrightFormIntake)
const mockOnError = vi.mocked(onError)
const mockOnSuccess = vi.mocked(onSuccess)
const mockReload = vi.fn<typeof window.location.reload>()
const originalWindowLocationDescriptor = Object.getOwnPropertyDescriptor(window, 'location')

const EMPTY_PAGE = {
  copyright_notices: [],
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
}

function makePendingIntakeCase(id: string, workDescription: string): CopyrightStaffQueueItem {
  return makeCopyrightStaffQueueItem({
    id,
    work_description: workDescription,
    form_review: {
      intake_id: `intake-${id}`,
      source_kind: 'guest_form',
      screening: {
        attempt_id: `attempt-${id}`,
        state: 'completed',
        recommendation: 'invalid_or_spam',
        rationale: 'Needs review.',
        guidance: null,
      },
      review: null,
    },
    reasons: ['form_intake_review'],
  })
}

describe('CopyrightStaffQueue in-place refresh', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockReviewFormIntake.mockResolvedValue(undefined)
    mockReplayAction.mockResolvedValue(undefined)
    mockList.mockResolvedValue(EMPTY_PAGE)
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { reload: mockReload },
    })
  })

  afterEach(() => {
    if (originalWindowLocationDescriptor) {
      Object.defineProperty(window, 'location', originalWindowLocationDescriptor)
    }
  })

  it('refreshes the queue in place after approving an intake without reloading the page', async () => {
    const approvedCase = makePendingIntakeCase('approved', 'Approved photograph.')
    const remainingCase = makeCopyrightStaffQueueItem({
      id: 'remaining',
      work_description: 'Remaining photograph.',
    })
    mockList.mockResolvedValueOnce({
      copyright_notices: [remainingCase],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })

    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [approvedCase, remainingCase],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )

    const rationaleInput = screen.getByLabelText('Review rationale')
    fireEvent.change(rationaleInput, { target: { value: '  Verified ownership evidence.  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approve intake' }))

    await waitFor(() => {
      expect(mockOnSuccess).toHaveBeenCalledWith('Approve intake recorded.')
    })
    expect(mockReviewFormIntake).toHaveBeenCalledWith(
      'intake-approved',
      true,
      'Verified ownership evidence.',
    )
    expect(mockList).toHaveBeenCalledTimes(1)
    expect(mockList).toHaveBeenCalledWith()
    expect(mockReload).not.toHaveBeenCalled()
    expect(screen.queryByText('Approved photograph.')).not.toBeInTheDocument()
    expect(screen.getByText('Remaining photograph.')).toBeVisible()
    expect(rationaleInput).toHaveValue('')
  })

  it('refreshes the queue in place after a recovery action without clearing a drafted rationale', async () => {
    const failedActionCase = makeCopyrightStaffQueueItem({
      id: 'failed-action-case',
      work_description: 'Case with failed action.',
      action_intents: [
        {
          id: 'action-intent-123',
          target_id: 'target-1',
          action: 'withhold',
          state: 'failed',
          failure_message: 'Delivery provider unavailable.',
        },
      ],
      reasons: ['action_failed'],
    })
    const remainingCase = makeCopyrightStaffQueueItem({
      id: 'remaining',
      work_description: 'Remaining photograph.',
    })
    mockList.mockResolvedValueOnce({
      copyright_notices: [remainingCase],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })

    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [failedActionCase],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )

    const rationaleInput = screen.getByLabelText('Review rationale')
    fireEvent.change(rationaleInput, { target: { value: 'Draft rationale for another case.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(mockOnSuccess).toHaveBeenCalledWith('Media action queued again.')
    })
    expect(mockReplayAction).toHaveBeenCalledWith('failed-action-case', 'action-intent-123')
    expect(mockList).toHaveBeenCalledTimes(1)
    expect(mockReload).not.toHaveBeenCalled()
    expect(screen.getByText('Remaining photograph.')).toBeVisible()
    expect(rationaleInput).toHaveValue('Draft rationale for another case.')
  })

  it('refreshes all loaded pages in place after a review action on a multi-page queue', async () => {
    const firstCase = makeCopyrightStaffQueueItem({
      id: 'page-1',
      work_description: 'Page one photograph.',
    })
    const secondCase = makePendingIntakeCase('page-2', 'Page two photograph.')
    const thirdCase = makeCopyrightStaffQueueItem({
      id: 'page-3',
      work_description: 'Page three photograph.',
    })
    mockList
      .mockResolvedValueOnce({
        copyright_notices: [secondCase],
        page_info: { has_next_page: false, start_cursor: 'cursor-1', end_cursor: null },
      })
      .mockResolvedValueOnce({
        copyright_notices: [firstCase],
        page_info: { has_next_page: true, start_cursor: null, end_cursor: 'cursor-refreshed' },
      })
      .mockResolvedValueOnce({
        copyright_notices: [thirdCase],
        page_info: { has_next_page: false, start_cursor: 'cursor-refreshed', end_cursor: null },
      })

    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [firstCase],
          page_info: { has_next_page: true, start_cursor: null, end_cursor: 'cursor-1' },
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Page two photograph.')).toBeVisible()

    fireEvent.change(screen.getByLabelText('Review rationale'), {
      target: { value: 'Approved from second page.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Approve intake' }))

    await waitFor(() => {
      expect(mockOnSuccess).toHaveBeenCalledWith('Approve intake recorded.')
    })
    expect(mockReload).not.toHaveBeenCalled()
    expect(mockList).toHaveBeenNthCalledWith(2)
    expect(mockList).toHaveBeenNthCalledWith(3, { after: 'cursor-refreshed' })
    expect(screen.queryByText('Page two photograph.')).not.toBeInTheDocument()
    expect(screen.getByText('Page one photograph.')).toBeVisible()
    expect(screen.getByText('Page three photograph.')).toBeVisible()
  })

  it('keeps the success toast, retries refresh on failure, and still loads more with the same cursor', async () => {
    const approvedCase = makePendingIntakeCase('approved', 'Approved photograph.')
    const remainingCase = makeCopyrightStaffQueueItem({
      id: 'remaining',
      work_description: 'Remaining photograph.',
    })
    const nextPageCase = makeCopyrightStaffQueueItem({
      id: 'next-page',
      work_description: 'Next page photograph.',
    })
    mockList
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce({
        copyright_notices: [remainingCase],
        page_info: { has_next_page: true, start_cursor: null, end_cursor: 'cursor-same' },
      })
      .mockResolvedValueOnce({
        copyright_notices: [nextPageCase],
        page_info: { has_next_page: false, start_cursor: 'cursor-same', end_cursor: null },
      })

    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [approvedCase],
          page_info: { has_next_page: true, start_cursor: null, end_cursor: 'cursor-same' },
        }}
      />,
    )

    fireEvent.change(screen.getByLabelText('Review rationale'), {
      target: { value: 'Intake verified.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Approve intake' }))

    await waitFor(() => {
      expect(mockOnSuccess).toHaveBeenCalledWith('Approve intake recorded.')
    })
    expect(mockOnError).not.toHaveBeenCalled()
    expect(mockReload).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Review rationale')).toHaveValue('')
    const refreshAlert = screen.getByText('Failed to load more')
    expect(refreshAlert).toBeVisible()

    fireEvent.click(within(refreshAlert.parentElement!).getByRole('button', { name: /retry/i }))
    expect(await screen.findByText('Remaining photograph.')).toBeVisible()
    expect(screen.queryByText('Approved photograph.')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Next page photograph.')).toBeVisible()
    expect(mockList).toHaveBeenNthCalledWith(2)
    expect(mockList).toHaveBeenNthCalledWith(3, { after: 'cursor-same' })
  })

  it('keeps the rationale and skips queue refresh when a review action fails', async () => {
    const actionError = new Error('Server error')
    mockReviewFormIntake.mockRejectedValueOnce(actionError)
    const pendingCase = makePendingIntakeCase('pending', 'Pending photograph.')

    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: [pendingCase],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )

    const rationaleInput = screen.getByLabelText('Review rationale')
    fireEvent.change(rationaleInput, { target: { value: 'Keep this rationale.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approve intake' }))

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(actionError, {
        fallback: 'We could not record that copyright review action.',
        tags: { form: 'copyright-staff-review' },
      })
    })
    expect(mockOnSuccess).not.toHaveBeenCalled()
    expect(mockList).not.toHaveBeenCalled()
    expect(mockReload).not.toHaveBeenCalled()
    expect(rationaleInput).toHaveValue('Keep this rationale.')
  })
})
