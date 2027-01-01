import '@/test-helpers/next-navigation.mock-support'
import { mockSubmitReport } from '@/test-helpers/components/shared/report-dialog.mock-support'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { AuthContext } from '@/lib/auth/context'
import { ReportDialog } from '../report-dialog'
import { ReportInlineButton } from '../report-menu-item'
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

  it('quotes the reported note and sends its delivery, not its text', async () => {
    mockSubmitReport.mockResolvedValue({ report: { id: 'report', status: 'pending' } })
    render(
      <ReportDialog
        {...defaultProps}
        entityType='user'
        entityId='sender-1'
        reportedNote={{ deliveryId: 'delivery-1', text: 'Rude words' }}
      />,
    )
    expect(screen.getByText('Rude words')).toHaveAttribute('dir', 'auto')
    expect(screen.getByRole('textbox')).toHaveValue('')

    fireEvent.click(screen.getByRole('radio', { name: 'Harassment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))

    expect(await screen.findByText(/report submitted/i)).toBeInTheDocument()
    expect(mockSubmitReport).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: 'sender-1', deliveryId: 'delivery-1', note: undefined }),
    )
  })

  it('reports a vouch note by its stable id', async () => {
    mockSubmitReport.mockResolvedValue({ report: { id: 'report', status: 'pending' } })
    render(
      <ReportDialog
        {...defaultProps}
        entityType='user'
        entityId='author'
        reportedNote={{ vouchNoteId: 'note-id', text: 'Public note' }}
      />,
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Spam' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
    expect(await screen.findByText(/report submitted/i)).toBeVisible()
    expect(mockSubmitReport).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: 'author',
        vouchNoteId: 'note-id',
        deliveryId: undefined,
      }),
    )
  })

  it('keeps a second note from the same sender reportable', async () => {
    mockSubmitReport.mockResolvedValue({ report: { id: 'report', status: 'pending' } })
    const dialog = (deliveryId: string) => (
      <ReportDialog
        {...defaultProps}
        entityType='user'
        entityId='sender-1'
        reportedNote={{ deliveryId, text: deliveryId }}
      />
    )
    const { rerender } = render(dialog('delivery-1'))
    fireEvent.click(screen.getByRole('radio', { name: 'Spam' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
    expect(await screen.findByText(/report submitted/i)).toBeInTheDocument()

    rerender(dialog('delivery-2'))
    expect(screen.getByRole('button', { name: 'Submit report' })).toBeInTheDocument()
    rerender(dialog('delivery-1'))
    expect(screen.getByText(/report submitted/i)).toBeInTheDocument()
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
})
