import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { AuthContext } from '@/lib/auth/context'
import { ApiError } from '@vouchington/api-client'
import { ErrorMessages } from '@/lib/i18n/error-messages'

const { mockSubmitReport, mockToastError } = vi.hoisted(() => ({
  mockSubmitReport: vi.fn<VitestLooseMock>(),
  mockToastError: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@/lib/api/client/reports'),
  () =>
    ({
      submitReport: mockSubmitReport,
      MODERATION_REPORT_REASON_OPTIONS: [
        { value: 'spam', label: 'Spam' },
        { value: 'harassment', label: 'Harassment' },
        { value: 'misinformation', label: 'Misinformation' },
        { value: 'illegal_content', label: 'Illegal content' },
        { value: 'vote_manipulation', label: 'Vote manipulation' },
        { value: 'proof', label: 'Ask for proof' },
        { value: 'other', label: 'Other' },
      ],
    }) as unknown as typeof import('@/lib/api/client/reports'),
)

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { error: mockToastError },
    }) as unknown as typeof import('sonner'),
)

import { ReportDialog } from '../report-dialog'
import { ReportInlineButton } from '../report-menu-item'
import { markReportSubmitted } from '../report-state'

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

  it('renders reason radios when open', () => {
    render(<ReportDialog {...defaultProps} />)
    expect(screen.getByRole('radio', { name: 'Spam' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Harassment' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Misinformation' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Illegal content' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Vote manipulation' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Other' })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Ask for proof' })).not.toBeInTheDocument()
  })

  it('offers the proof reason to eligible members on posts', () => {
    render(
      <AuthContext
        value={{
          currentUser: { id: 'member', roles: [], account_type: null, canFlagPostForProof: true },
          isAuthenticated: true,
        }}
      >
        <ReportDialog {...defaultProps} />
      </AuthContext>,
    )
    expect(screen.getByRole('radio', { name: 'Ask for proof' })).toBeInTheDocument()
  })

  it.each([
    ['Ask for proof', 'proof', 'Illegal content', 'illegal_content'],
    ['Illegal content', 'illegal_content', 'Ask for proof', 'proof'],
  ])(
    'allows reporting %s first and %s in the same session',
    async (first, firstReason, second, secondReason) => {
      mockSubmitReport.mockResolvedValue({ report: { id: 'report', status: 'pending' } })
      render(
        <AuthContext
          value={{
            currentUser: { id: 'member', roles: [], account_type: null, canFlagPostForProof: true },
            isAuthenticated: true,
          }}
        >
          <ReportInlineButton
            entityType='post'
            entityId='post-1'
            isAuthenticated
          />
        </AuthContext>,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Report' }))
      fireEvent.click(screen.getByRole('radio', { name: first }))
      fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
      expect(await screen.findByText(/report submitted/i)).toBeInTheDocument()

      fireEvent.keyDown(document, { key: 'Escape' })
      fireEvent.click(screen.getByRole('button', { name: 'Report' }))
      expect(screen.queryByRole('radio', { name: first })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('radio', { name: second }))
      fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
      expect(await screen.findByText(/report submitted/i)).toBeInTheDocument()

      expect(mockSubmitReport).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ reason: firstReason }),
      )
      expect(mockSubmitReport).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ reason: secondReason }),
      )
    },
  )

  it('submit button is disabled until a reason is selected', () => {
    render(<ReportDialog {...defaultProps} />)
    const submitBtn = screen.getByRole('button', { name: 'Submit report' })
    expect(submitBtn).toHaveProperty('disabled', true)

    fireEvent.click(screen.getByRole('radio', { name: 'Spam' }))
    expect(submitBtn).toHaveProperty('disabled', false)
  })

  it('enables submit when vote_manipulation is selected for a post', () => {
    render(<ReportDialog {...defaultProps} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Vote manipulation' }))
    expect(screen.getByRole('button', { name: 'Submit report' })).toHaveProperty('disabled', false)
  })

  it('does not render vote_manipulation radio for non-post entities', () => {
    render(
      <ReportDialog
        {...defaultProps}
        entityType='user'
      />,
    )
    expect(screen.queryByRole('radio', { name: 'Vote manipulation' })).toBeNull()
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
