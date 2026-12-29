import { h, renderStaff } from '@/test-helpers/components/disputes-client.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
    h.mockUpdateDisputeDraft.mockResolvedValueOnce({ dispute: makeDispute() })
    await renderStaff()
    fireEvent.click(screen.getByRole('button', { name: /approve/i }))
    await waitFor(() =>
      expect(h.mockOnError).toHaveBeenCalledWith(
        error,
        expect.objectContaining({ fallback: 'Failed to approve dispute' }),
      ),
    )
  })

  it('guards edits after approval until the response is sent', async () => {
    const approved = makeDispute({ approved_at: 'x', sent_at: null })
    h.mockApproveDispute.mockResolvedValueOnce({ dispute: approved })
    h.mockSendDisputeResolution.mockResolvedValueOnce({ dispute: { ...approved, sent_at: 'y' } })
    await renderStaff()
    fireEvent.click(screen.getByRole('button', { name: /approve/i }))
    const send = screen.getByRole('button', { name: /send/i })
    await waitFor(() => expect(send).toBeEnabled())
    const response = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(response, { target: { value: 'Annotation text' } })
    const canLeave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    expect(canLeave()).toBe(false)
    fireEvent.click(send)
    await waitFor(() => expect(response).toBeDisabled())
    expect(canLeave()).toBe(true)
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
    await waitFor(() => expect(h.mockApproveDispute).toHaveBeenCalledWith('dispute-1'))
  })
})
