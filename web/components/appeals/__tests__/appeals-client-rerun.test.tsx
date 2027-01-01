import {
  h,
  openStaffClient,
  clickApprove,
} from '@/test-helpers/components/appeals-client.mock-support'
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeAppeal } from '@/test-helpers/appeals-client-fixtures'
const previousDraft = {
  ai_drafted_at: '2026-01-01T00:00:00.000Z',
  latest_lifecycle_change_id: 'change-1',
}
const queuedRerun = {
  queued: true,
  rerun_by_id: 'staff-1',
  run_id: 'appeal_resolution_request-1',
}

describe('AppealsClient — draft reruns', () => {
  afterEach(() => {
    vi.resetAllMocks()
  })

  it('replaces the row only with the authoritative appeal returned after Re-run AI is queued', async () => {
    const appeal = makeAppeal(previousDraft)
    h.mockEnqueueAppealAIDraftRerun.mockResolvedValueOnce(queuedRerun)
    h.mockReconcileAppealAIDraft.mockResolvedValueOnce({
      appeal: makeAppeal({
        ai_drafted_at: '2026-01-01T00:01:00.000Z',
        latest_lifecycle_change_id: 'change-2',
        ai_public_response: 'Authoritative AI draft',
      }),
    })
    await openStaffClient([appeal])
    await act(async () => {
      fireEvent.click(screen.getByTitle('Re-run AI'))
    })
    expect(h.mockEnqueueAppealAIDraftRerun).toHaveBeenCalledWith('appeal-1')
    expect(h.mockReconcileAppealAIDraft).toHaveBeenCalledWith(appeal, expect.any(AbortSignal))
    expect(await screen.findByText('Authoritative AI draft')).toBeInTheDocument()
  })

  it('allows switching appeals and resumes the queued draft when reopened', async () => {
    const firstAppeal = makeAppeal({ id: 'appeal-1' })
    const secondAppeal = makeAppeal({ id: 'appeal-2' })
    const firstReconciliation = Promise.withResolvers<{ appeal: ReturnType<typeof makeAppeal> }>()
    h.mockEnqueueAppealAIDraftRerun.mockResolvedValue(queuedRerun)
    h.mockReconcileAppealAIDraft.mockReturnValueOnce(firstReconciliation.promise)
    await openStaffClient([firstAppeal, secondAppeal])
    const editor = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(editor, { target: { value: 'Stale edit' } })
    await act(async () => {
      fireEvent.click(screen.getByTitle('Re-run AI'))
    })
    expect(screen.getByTitle('Re-run AI')).toBeDisabled()
    expect(editor).toBeDisabled()
    const [firstOpenButton, secondOpenButton] = screen.getAllByRole('button', {
      name: 'Review',
      hidden: true,
    })
    expect(firstOpenButton).toBeDisabled()
    expect(secondOpenButton).toBeEnabled()
    h.mockGetModerationAppeal.mockResolvedValueOnce(secondAppeal)
    const signal = h.mockReconcileAppealAIDraft.mock.calls[0]![1]
    await act(async () => {
      fireEvent.click(secondOpenButton!)
    })
    expect(signal.aborted).toBe(true)
    expect(h.mockEnqueueAppealAIDraftRerun).toHaveBeenCalledOnce()
    await act(async () => {
      firstReconciliation.resolve({ appeal: firstAppeal })
      await firstReconciliation.promise
    })
    const updated = makeAppeal({ public_response: 'Completed draft' })
    h.mockGetModerationAppeal.mockResolvedValueOnce(updated)
    h.mockReconcileAppealAIDraft.mockResolvedValueOnce({ appeal: updated })
    await act(async () => {
      fireEvent.click(firstOpenButton!)
    })
    expect(screen.getByDisplayValue('Completed draft')).toBeEnabled()
    h.mockApproveAppeal.mockResolvedValueOnce({ appeal: updated })
    await clickApprove()
    expect(h.mockUpdateAppealDraft).not.toHaveBeenCalled()
    expect(h.mockEnqueueAppealAIDraftRerun).toHaveBeenCalledOnce()
  })

  it('replaces a local draft with the authoritative rerun response before approving', async () => {
    const appeal = makeAppeal(previousDraft)
    h.mockEnqueueAppealAIDraftRerun.mockResolvedValueOnce(queuedRerun)
    h.mockReconcileAppealAIDraft.mockResolvedValueOnce({
      appeal: makeAppeal({
        ai_drafted_at: '2026-01-01T00:01:00.000Z',
        latest_lifecycle_change_id: 'change-2',
        ai_public_response: 'Authoritative AI draft',
        public_response: 'Authoritative public response',
      }),
    })
    h.mockApproveAppeal.mockResolvedValueOnce({ appeal: makeAppeal({ approved_at: 'x' }) })
    await openStaffClient([appeal])
    const textarea = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(textarea, { target: { value: 'Stale local response' } })
    await act(async () => {
      fireEvent.click(screen.getByTitle('Re-run AI'))
    })
    expect((textarea as HTMLTextAreaElement).value).toBe('Authoritative public response')
    expect(screen.queryByDisplayValue('Stale local response')).not.toBeInTheDocument()
    await clickApprove()
    expect(h.mockApproveAppeal).toHaveBeenCalledWith('appeal-1', 'Authoritative public response')
    expect(h.mockUpdateAppealDraft).not.toHaveBeenCalled()
  })

  it('reuses a queued rerun after a read failure but replaces it after polling times out', async () => {
    const appeal = makeAppeal(previousDraft)
    h.mockEnqueueAppealAIDraftRerun.mockResolvedValueOnce(queuedRerun)
    h.mockReconcileAppealAIDraft
      .mockRejectedValueOnce(new Error('read failed'))
      .mockRejectedValueOnce(new h.AppealDraftReconciliationTimeoutError('timed out'))
      .mockResolvedValueOnce({
        appeal: makeAppeal({
          ai_drafted_at: '2026-01-01T00:01:00.000Z',
          latest_lifecycle_change_id: 'change-2',
          ai_public_response: 'Reconciled AI draft',
        }),
      })
    await openStaffClient([appeal])
    await act(async () => {
      fireEvent.click(screen.getByTitle('Re-run AI'))
    })
    expect(h.mockOnError).toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByTitle('Re-run AI'))
    })

    expect(h.mockReconcileAppealAIDraft).toHaveBeenCalledTimes(2)
    expect(h.mockEnqueueAppealAIDraftRerun).toHaveBeenCalledTimes(1)
    await act(async () => {
      fireEvent.click(screen.getByTitle('Re-run AI'))
    })

    expect(h.mockReconcileAppealAIDraft).toHaveBeenCalledTimes(3)
    expect(h.mockEnqueueAppealAIDraftRerun).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('Reconciled AI draft')).toBeInTheDocument()
  })
})
