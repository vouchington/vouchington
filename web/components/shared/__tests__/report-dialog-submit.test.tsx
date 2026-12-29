import '@/test-helpers/next-navigation.mock-support'
import {
  mockSubmitReport,
  mockToastError,
} from '@/test-helpers/components/shared/report-dialog.mock-support'
import { ApiError } from '@vouchington/api-client'
import { ErrorMessages } from '@/lib/i18n/error-messages'
import { markReportSubmitted } from '../report-state'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { AuthContext } from '@/lib/auth/context'
import { ReportDialog } from '../report-dialog'
describe('ReportDialog', () => {
  const defaultProps = {
    entityType: 'post' as const,
    entityId: 'post-1',
    open: true,
    onOpenChange: vi.fn<VitestLooseMock>(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
  })

  it('can select a reason and submit; shows success state', async () => {
    mockSubmitReport.mockResolvedValueOnce({ report: { id: 'r1', status: 'pending' } })
    render(<ReportDialog {...defaultProps} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Spam' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))

    await act(async () => {
      await mockSubmitReport.mock.results.at(-1)!.value
    })
    expect(screen.getByText(/report submitted/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit report' })).toBeNull()
    expect(mockSubmitReport).toHaveBeenCalledWith({
      entityType: 'post',
      entityId: 'post-1',
      reason: 'spam',
      note: undefined,
      cf_turnstile_response: 'test-turnstile-token',
    })
  })

  it('shows 429 toast and keeps dialog open on rate limit error', async () => {
    mockSubmitReport.mockRejectedValueOnce(new ApiError('Too many requests', 429, {}))
    const onOpenChange = vi.fn<VitestLooseMock>()
    render(
      <ReportDialog
        {...defaultProps}
        onOpenChange={onOpenChange}
      />,
    )

    fireEvent.click(screen.getByRole('radio', { name: 'Other' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))

    await act(async () => {
      await mockSubmitReport.mock.results.at(-1)!.value.catch(() => undefined)
    })
    expect(mockToastError).toHaveBeenCalledWith('You are reporting too often. Please wait an hour.')
    // Dialog stays open — onOpenChange should not have been called with false by the submit
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    // Form is still visible
    expect(screen.getByRole('radio', { name: 'Spam' })).toBeInTheDocument()
  })

  it('says that the session has ended', async () => {
    mockSubmitReport.mockRejectedValueOnce(
      new ApiError('Unauthorized', 401, { code: 'AUTH_REQUIRED' }),
    )
    render(
      <>
        <ErrorMessages />
        <ReportDialog {...defaultProps} />
      </>,
    )

    fireEvent.click(screen.getByRole('radio', { name: 'Other' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You are signed out. Sign in from another tab, then try again here.',
    )
  })

  it('resets report availability when the viewer changes in the same tab', () => {
    const dialog = (id: string) => (
      <AuthContext
        value={{
          currentUser: { id, roles: [], account_type: null, canFlagPostForProof: true },
          isAuthenticated: true,
        }}
      >
        <ReportDialog {...defaultProps} />
      </AuthContext>
    )
    const { rerender } = render(dialog('first'))
    act(() => {
      markReportSubmitted('first', 'post', 'post-1', false)
    })
    expect(screen.queryByRole('radio', { name: 'Spam' })).toBeNull()
    expect(screen.getByRole('radio', { name: 'Ask for proof' })).toBeEnabled()
    rerender(dialog('second'))
    expect(screen.getByRole('radio', { name: 'Spam' })).toBeEnabled()
    rerender(dialog('first'))
    expect(screen.queryByRole('radio', { name: 'Spam' })).toBeNull()
  })

  it('locks the submitted note and reason until a failed request settles', async () => {
    const pending = Promise.withResolvers<never>()
    mockSubmitReport.mockReturnValueOnce(pending.promise)
    render(<ReportDialog {...defaultProps} />)
    const note = screen.getByRole('textbox')
    fireEvent.change(note, { target: { value: 'Original' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Spam' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
    expect(note).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Other' })).toBeDisabled()
    await act(async () => {
      pending.reject(new Error('offline'))
    })
    expect(note).toBeEnabled()
    expect(note).toHaveValue('Original')
    expect(screen.getByRole('radio', { name: 'Spam' })).toBeChecked()
  })

  it('shows inline error on 422', async () => {
    mockSubmitReport.mockRejectedValueOnce(
      new ApiError('Validation failed', 422, { message: 'Validation failed' }),
    )
    render(<ReportDialog {...defaultProps} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Other' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))

    await act(async () => {
      await mockSubmitReport.mock.results.at(-1)!.value.catch(() => undefined)
    })
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('shows success state immediately on reopen when sessionStorage flag is set', () => {
    sessionStorage.setItem('report:guest:post:post-1', 'submitted')
    render(<ReportDialog {...defaultProps} />)
    expect(screen.getByText(/report submitted/i)).toBeInTheDocument()
  })

  it('updates success state when another report control submits the same entity', async () => {
    render(<ReportDialog {...defaultProps} />)
    act(() => {
      markReportSubmitted('guest', 'post', 'post-1', false)
    })

    expect(screen.getByText(/report submitted/i)).toBeInTheDocument()
  })
})
