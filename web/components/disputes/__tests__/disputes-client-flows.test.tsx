import { ApiError } from '@vouchington/api-client'
import { h, renderStaff } from '@/test-helpers/components/disputes-client.mock-support'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReviewDispute } from '@/types/review-disputes'
import { DisputesClient } from '../disputes-client'
import { makeDispute, makeDisputesData } from '@/test-helpers/disputes-client-fixtures'
describe('DisputesClient — error handling, member tier, pagination, reducer', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('routes errors through onError for approve', async () => {
    const error = new Error('Server error')
    h.mockApproveDispute.mockRejectedValueOnce(error)
    await renderStaff()
    fireEvent.click(screen.getByRole('button', { name: /approve/i }))
    await waitFor(() =>
      expect(h.mockOnError).toHaveBeenCalledWith(
        error,
        expect.objectContaining({ fallback: 'Failed to approve dispute' }),
      ),
    )
  })

  it('refreshes a changed response instead of saving an undone edit', async () => {
    h.mockApproveDispute.mockRejectedValueOnce(new ApiError('Conflict', 409))
    h.mockGetAuthoritativeReviewDispute.mockResolvedValueOnce(
      makeDispute({ public_response: 'Changed response' }),
    )
    await renderStaff()
    const response = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(response, { target: { value: 'Temporary edit' } })
    fireEvent.change(response, { target: { value: 'Some response' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(response).toHaveValue('Changed response'))
    expect(h.mockUpdateDisputeDraft).not.toHaveBeenCalled()
    expect(h.mockApproveDispute).toHaveBeenCalledWith('dispute-1', 'Some response')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('closes the stale editor if a conflict refresh fails', async () => {
    h.mockApproveDispute.mockRejectedValueOnce(new ApiError('Conflict', 409))
    h.mockGetAuthoritativeReviewDispute.mockRejectedValueOnce(new Error('Offline'))
    await renderStaff()
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(h.mockGetAuthoritativeReviewDispute).toHaveBeenCalledWith('dispute-1')
  })

  const canLeave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

  async function startSave() {
    const save = Promise.withResolvers<{ dispute: ReviewDispute }>()
    h.mockUpdateDisputeDraft.mockReturnValueOnce(save.promise)
    await renderStaff()
    const response = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(response, { target: { value: 'Local draft' } })
    expect(canLeave()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(response).toBeDisabled()
    expect(canLeave()).toBe(false)
    return { save, response }
  }

  it('locks while saving and approving and shows the recorded text through delivery', async () => {
    const approval = Promise.withResolvers<{ dispute: ReviewDispute }>()
    h.mockApproveDispute.mockReturnValueOnce(approval.promise)
    const { save, response } = await startSave()
    const approved = makeDispute({ approved_at: 'x', public_response: 'Recorded response' })
    await act(async () =>
      save.resolve({ dispute: makeDispute({ public_response: 'Local draft' }) }),
    )
    expect(response).toBeDisabled()
    expect(h.mockApproveDispute).toHaveBeenCalledWith('dispute-1', 'Local draft')
    expect(canLeave()).toBe(true)
    await act(async () => approval.resolve({ dispute: approved }))
    expect(response).toHaveValue('Recorded response')
    expect(response).toBeDisabled()
    expect(canLeave()).toBe(true)
    h.mockSendDisputeResolution.mockResolvedValueOnce({ dispute: { ...approved, sent_at: 'y' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    })
    expect(h.mockSendDisputeResolution).toHaveBeenCalledWith('dispute-1')
    expect(response).toBeDisabled()
    expect(response).toHaveValue('Recorded response')
    expect(canLeave()).toBe(true)
  })

  it('restores the guarded editable text after a failed save', async () => {
    const { save, response } = await startSave()
    await act(async () => save.reject(new Error('Save failed')))
    expect(h.mockApproveDispute).not.toHaveBeenCalled()
    expect(response).toBeEnabled()
    expect(response).toHaveValue('Local draft')
    expect(canLeave()).toBe(false)
  })

  it('routes errors through onError for send', async () => {
    const error = new Error('Send failed')
    h.mockSendDisputeResolution.mockRejectedValueOnce(error)
    const approved = makeDispute({ approved_at: 'x', sent_at: null })
    await renderStaff([approved])
    fireEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() =>
      expect(h.mockOnError).toHaveBeenCalledWith(
        error,
        expect.objectContaining({ fallback: 'Failed to send dispute resolution' }),
      ),
    )
  })

  it('renders member tier view', () => {
    const memberDispute: ReviewDispute = {
      id: 'dispute-m1',
      post_id: 'post-m1',
      post_label: 'A review',
      topic_id: 'topic-m1',
      reason: 'privacy_violation',
      status: 'pending',
      post_content: {
        text: 'Some Review',
        declared_language: null,
        lingua_rs_detected_language: null,
      },
      created_at: '2026-01-01T00:00:00Z',
    }
    render(
      <DisputesClient
        viewerTier='member'
        data={makeDisputesData([memberDispute])}
      />,
    )
    expect(screen.getByText('1 dispute')).toBeInTheDocument()
  })

  it('appends the next page with the current filter and preserves stable IDs', async () => {
    h.mockListReviewDisputesClient.mockResolvedValueOnce({
      disputes: [makeDispute(), makeDispute({ id: 'dispute-2' })],
      page_info: { has_next_page: false, end_cursor: null },
    })
    render(
      <DisputesClient
        viewerTier='staff'
        data={{ disputes: [], page_info: { has_next_page: true, end_cursor: 'cursor-abc' } }}
        statusFilter='pending'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() =>
      expect(h.mockListReviewDisputesClient).toHaveBeenCalledWith({
        after: 'cursor-abc',
        status: 'pending',
        mine: undefined,
      }),
    )
    expect(screen.getByText('2 disputes')).toBeVisible()
  })

  it('does not render Next page link when end_cursor is null', () => {
    render(
      <DisputesClient
        viewerTier='staff'
        data={makeDisputesData()}
      />,
    )
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument()
  })

  it('reducer edit_draft branch: updateDisputeDraft is called with edited text', async () => {
    h.mockUpdateDisputeDraft.mockResolvedValueOnce({ dispute: makeDispute() })
    h.mockApproveDispute.mockResolvedValueOnce({ dispute: makeDispute({ approved_at: 'x' }) })
    await renderStaff()
    fireEvent.change(screen.getByPlaceholderText('Edit the public response...'), {
      target: { value: 'Updated response' },
    })
    fireEvent.click(screen.getByRole('button', { name: /approve/i }))
    await waitFor(() =>
      expect(h.mockUpdateDisputeDraft).toHaveBeenCalledWith('dispute-1', {
        public_response: 'Updated response',
      }),
    )
    await waitFor(() =>
      expect(h.mockApproveDispute).toHaveBeenCalledWith('dispute-1', 'Updated response'),
    )
  })
})
