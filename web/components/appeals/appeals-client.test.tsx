import { ApiError } from '@vouchington/api-client'
import {
  h,
  renderStaffClient,
  openStaffClient,
  clickApprove,
} from '@/test-helpers/components/appeals-client.mock-support'
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { makeAppeal, makeAppealsData } from '@/test-helpers/appeals-client-fixtures'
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
    await openStaffClient()
    await clickApprove()
    expect(h.mockApproveAppeal).toHaveBeenCalledWith('appeal-1', 'Some response')
  })

  it('requires a fresh approval after another moderator replaces a saved edit', async () => {
    await openStaffClient()
    const field = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(field, { target: { value: 'Reviewed edit' } })
    h.mockUpdateAppealDraft.mockResolvedValueOnce({
      appeal: makeAppeal({ public_response: 'Reviewed edit' }),
    })
    h.mockApproveAppeal.mockRejectedValueOnce(new ApiError('Changed', 409))
    h.mockGetAuthoritativeAppeal.mockResolvedValueOnce(
      makeAppeal({ public_response: 'Latest decision' }),
    )
    await clickApprove()
    expect(h.mockApproveAppeal).toHaveBeenCalledExactlyOnceWith('appeal-1', 'Reviewed edit')
    expect(field).toHaveValue('Latest decision')
    expect(screen.getByRole('button', { name: /send/i })).toBeDisabled()
    h.mockApproveAppeal.mockResolvedValueOnce({
      appeal: makeAppeal({ approved_at: 'x', public_response: 'Latest decision' }),
    })
    await clickApprove()
    expect(h.mockUpdateAppealDraft).toHaveBeenCalledOnce()
    expect(h.mockApproveAppeal).toHaveBeenLastCalledWith('appeal-1', 'Latest decision')
  })

  it('skips a reverted edit and lets the current approver stand', async () => {
    await openStaffClient()
    const field = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(field, { target: { value: 'Temporary edit' } })
    fireEvent.change(field, { target: { value: 'Some response' } })
    h.mockApproveAppeal.mockRejectedValueOnce(new ApiError('Changed', 409))
    h.mockGetAuthoritativeAppeal.mockResolvedValueOnce(makeAppeal({ approved_at: 'x' }))
    await clickApprove()
    expect(h.mockUpdateAppealDraft).not.toHaveBeenCalled()
    expect(field).toBeDisabled()
  })

  it('only retries the read when the approval conflict refresh fails', async () => {
    await openStaffClient()
    h.mockApproveAppeal.mockRejectedValueOnce(new ApiError('Changed', 409))
    h.mockGetAuthoritativeAppeal.mockRejectedValueOnce(new Error('Disconnected'))
    await clickApprove()
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull()
    h.mockGetAuthoritativeAppeal.mockResolvedValueOnce(makeAppeal({ public_response: 'Current' }))
    const retry = screen.getByRole('button', { name: /try again/i })
    retry.focus()
    await act(async () => {
      fireEvent.click(retry)
    })
    expect(screen.getByRole('region', { name: /review/i })).toHaveFocus()
    expect(screen.getByPlaceholderText('Edit the public response...')).toHaveValue('Current')
    expect(h.mockApproveAppeal).toHaveBeenCalledOnce()
    expect(h.mockUpdateAppealDraft).not.toHaveBeenCalled()
  })

  it('calls onError when approveAppeal fails', async () => {
    h.mockApproveAppeal.mockRejectedValueOnce(new Error('Network error'))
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

  it('calls updateAppealDraft then approveAppeal when draft edited then Approve clicked', async () => {
    h.mockUpdateAppealDraft.mockResolvedValueOnce({ appeal: makeAppeal() })
    h.mockApproveAppeal.mockResolvedValueOnce({ appeal: makeAppeal({ approved_at: 'x' }) })
    await openStaffClient()
    const textarea = screen.getByPlaceholderText('Edit the public response...')
    fireEvent.change(textarea, { target: { value: 'New draft' } })
    await clickApprove()
    expect(h.mockUpdateAppealDraft).toHaveBeenCalled()
    expect(h.mockApproveAppeal).toHaveBeenCalledWith('appeal-1', 'New draft')
  })

  it('locks the editor while saving and shows the recorded reply after approval', async () => {
    const save = Promise.withResolvers<{ appeal: ReturnType<typeof makeAppeal> }>()
    h.mockUpdateAppealDraft.mockReturnValueOnce(save.promise)
    h.mockApproveAppeal.mockResolvedValueOnce({
      appeal: makeAppeal({ approved_at: 'x', public_response: 'Recorded draft' }),
    })
    await openStaffClient()
    const textarea = screen.getByPlaceholderText('Edit the public response...')
    const draft = { public_response: 'New draft' }
    fireEvent.change(textarea, { target: { value: draft.public_response } })
    const canLeave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    expect(canLeave()).toBe(false)
    await clickApprove()
    expect(textarea).toHaveValue(draft.public_response)
    expect(h.mockUpdateAppealDraft).toHaveBeenCalledWith('appeal-1', draft)
    expect(textarea).toBeDisabled()
    expect(h.mockApproveAppeal).not.toHaveBeenCalled()
    await act(async () => save.resolve({ appeal: makeAppeal(draft) }))
    expect(h.mockApproveAppeal).toHaveBeenCalledWith('appeal-1', 'New draft')
    expect(canLeave()).toBe(true)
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
