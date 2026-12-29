import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'

const h = vi.hoisted(() => ({
  AppealDraftReconciliationTimeoutError: class extends Error {},
  mockApproveAppeal: vi.fn<VitestLooseMock>(),
  mockSendAppealResolution: vi.fn<VitestLooseMock>(),
  mockResolveAppeal: vi.fn<VitestLooseMock>(),
  mockEnqueueAppealAIDraftRerun: vi.fn<VitestLooseMock>(),
  mockReconcileAppealAIDraft: vi.fn<VitestLooseMock>(),
  mockUpdateAppealDraft: vi.fn<VitestLooseMock>(),
  mockGetModerationAppeal: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockListModerationAppealsClient: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/appeals'), () => ({
  AppealDraftReconciliationTimeoutError: h.AppealDraftReconciliationTimeoutError,
  approveAppeal: h.mockApproveAppeal,
  sendAppealResolution: h.mockSendAppealResolution,
  resolveAppeal: h.mockResolveAppeal,
  enqueueAppealAIDraftRerun: h.mockEnqueueAppealAIDraftRerun,
  reconcileAppealAIDraft: h.mockReconcileAppealAIDraft,
  updateAppealDraft: h.mockUpdateAppealDraft,
  getModerationAppealClient: h.mockGetModerationAppeal,
  listModerationAppealsClient: h.mockListModerationAppealsClient,
}))

vi.mock(import('@/lib/on-error/on-error'), () => ({ default: h.mockOnError }))

import { AppealsClient } from './appeals-client'
import { makeAppeal, makeAppealsData } from '@/test-helpers/appeals-client-fixtures'

const previousDraft = {
  ai_drafted_at: '2026-01-01T00:00:00.000Z',
  latest_lifecycle_change_id: 'change-1',
}
const queuedRerun = {
  queued: true,
  rerun_by_id: 'staff-1',
  run_id: 'appeal_resolution_request-1',
}

function renderStaffClient(data = makeAppealsData(), uiLocale = 'en') {
  return render(
    <UiLocaleProvider uiLocale={uiLocale}>
      <AppealsClient
        viewerTier='staff'
        viewerRole='administrator'
        data={data}
      />
    </UiLocaleProvider>,
  )
}

async function openStaffClient(appeals = [makeAppeal()]) {
  h.mockGetModerationAppeal.mockResolvedValueOnce(appeals[0])
  renderStaffClient(makeAppealsData(appeals))
  await act(async () => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Review' })[0]!)
  })
}

async function clickApprove() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /approve/i }))
  })
}

describe('AppealsClient — rendering and staff actions', () => {
  afterEach(() => {
    vi.resetAllMocks()
  })

  it('renders the appeal count', () => {
    renderStaffClient()
    expect(screen.getByText('1 appeal')).toBeInTheDocument()
  })

  it('renders the plural appeal count in English', () => {
    renderStaffClient(makeAppealsData([makeAppeal(), makeAppeal({ id: 'appeal-2' })]))
    expect(screen.getByText('2 appeals')).toBeInTheDocument()
  })

  it('renders the plural appeal count in the resolved UI locale', () => {
    mergeMessages('es', esMessages)
    renderStaffClient(makeAppealsData([makeAppeal(), makeAppeal({ id: 'appeal-2' })]), 'es')

    expect(screen.getByText('2 apelaciones')).toBeInTheDocument()
    expect(screen.queryByText('2 appeals')).not.toBeInTheDocument()
  })

  it('has data-pw attribute', () => {
    const { container } = renderStaffClient()
    expect(container.querySelector('[data-pw="appeals-list"]')).not.toBeNull()
  })

  it('calls approveAppeal when Approve is clicked', async () => {
    h.mockApproveAppeal.mockResolvedValueOnce({ appeal: makeAppeal({ approved_at: 'x' }) })
    h.mockUpdateAppealDraft.mockResolvedValueOnce({ appeal: makeAppeal() })
    await openStaffClient()
    await clickApprove()
    expect(h.mockApproveAppeal).toHaveBeenCalledWith('appeal-1')
  })

  it('calls onError when approveAppeal fails', async () => {
    const err = new Error('Network error')
    h.mockApproveAppeal.mockRejectedValueOnce(err)
    h.mockUpdateAppealDraft.mockResolvedValueOnce({ appeal: makeAppeal() })
    await openStaffClient()
    await clickApprove()
    expect(h.mockOnError).toHaveBeenCalled()
  })

  it('updates public_response in state when draft is edited', async () => {
    await openStaffClient()
    const textarea = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(textarea, { target: { value: 'Updated draft text' } })
    expect((textarea as HTMLTextAreaElement).value).toBe('Updated draft text')
  })

  it('calls sendAppealResolution when Send is clicked', async () => {
    h.mockSendAppealResolution.mockResolvedValueOnce({ appeal: makeAppeal({ sent_at: 'x' }) })
    const approvedAppeal = makeAppeal({ approved_at: '2026-01-02T00:00:00Z', sent_at: null })
    await openStaffClient([approvedAppeal])
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /send/i }))
    })
    expect(h.mockSendAppealResolution).toHaveBeenCalledWith('appeal-1')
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
    expect(h.mockApproveAppeal).toHaveBeenCalledWith('appeal-1')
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

  it('calls resolveAppeal with accept when Accept is clicked', async () => {
    h.mockResolveAppeal.mockResolvedValueOnce({
      appeal: makeAppeal({
        status: 'resolved',
        approved_at: '2026-01-02T00:00:00Z',
        sent_at: '2026-01-03T00:00:00Z',
        resolved_at: '2026-01-04T00:00:00Z',
        resolution_action: 'accept',
      }),
    })
    await openStaffClient([
      makeAppeal({
        approved_at: '2026-01-02T00:00:00Z',
        sent_at: '2026-01-03T00:00:00Z',
      }),
    ])
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /accept/i }))
    })
    expect(h.mockResolveAppeal).toHaveBeenCalledWith('appeal-1', 'accept')
  })

  it('locks the editor while saving and shows the recorded reply after approval', async () => {
    const save = Promise.withResolvers<void>()
    h.mockUpdateAppealDraft.mockReturnValueOnce(save.promise)
    h.mockApproveAppeal.mockResolvedValueOnce({
      appeal: makeAppeal({ approved_at: 'x', public_response: 'Recorded draft' }),
    })
    await openStaffClient()
    const textarea = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(textarea, { target: { value: 'New draft' } })
    await clickApprove()
    expect(h.mockUpdateAppealDraft).toHaveBeenCalledWith('appeal-1', {
      public_response: 'New draft',
    })
    expect(textarea).toBeDisabled()
    expect(h.mockApproveAppeal).not.toHaveBeenCalled()
    await act(async () => save.resolve())
    expect(h.mockApproveAppeal).toHaveBeenCalledWith('appeal-1')
    expect(textarea).toHaveValue('Recorded draft')
    expect(textarea).toBeDisabled()
  })

  it('calls onError when updateAppealDraft fails and skips approve', async () => {
    h.mockUpdateAppealDraft.mockRejectedValueOnce(new Error('save failed'))
    await openStaffClient()
    const textarea = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(textarea, { target: { value: 'New draft' } })
    await clickApprove()
    expect(h.mockOnError).toHaveBeenCalled()
    expect(textarea).toBeEnabled()
    expect(textarea).toHaveValue('New draft')
    expect(h.mockApproveAppeal).not.toHaveBeenCalled()
  })
})
