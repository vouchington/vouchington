import '@/test-helpers/next-navigation.mock-support'
import { ApiError } from '@vouchington/api-client'
import { EmailVerificationRecoveryContext } from '@/lib/email-verification-recovery-context'
import { VouchNoteEditor } from '../vouch-note-editor'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { editVouchNote } from '@/lib/api/client/url-vouches'
import { VouchedLinks } from '../vouched-links'
import { LinkEndorsements } from '../link-endorsements'
import { removeReportedVouchNote } from '@/lib/api/client/reports'
import { RemoveVouchNote } from '@/components/admin/remove-vouch-note'

vi.mock(import('@/lib/api/client/url-vouches'), async original => ({
  ...(await original()),
  editVouchNote: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/reports'), async original => ({
  ...(await original()),
  removeReportedVouchNote: vi.fn<VitestLooseMock>(),
}))

describe('public vouch notes', () => {
  it('edits, retries and clears the note in Vouched Links', async () => {
    vi.mocked(editVouchNote).mockRejectedValueOnce({ status: 503 }).mockResolvedValue(undefined)
    render(
      <VouchedLinks
        query=''
        sort='newest'
        initialData={{
          results: [
            {
              id: 'page',
              title: 'Garden',
              description: null,
              hostname: 'example.com',
              url: 'https://example.com',
              created_at: '2026-01-01T00:00:00Z',
              note: 'First',
              note_id: 'id',
            },
          ],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    click('Edit note')
    const field = screen.getByLabelText('Public note (optional)')
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: 'Changed' } })
    click('Save')
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t check your note.')
    expect(field).toHaveValue('Changed')
    click('Save')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit note' })).toHaveFocus())
    expect(screen.getByText('Changed')).toBeVisible()
    expect(editVouchNote).toHaveBeenCalledWith('page', 'Changed')
    click('Edit note')
    fireEvent.change(screen.getByLabelText('Public note (optional)'), { target: { value: ' ' } })
    click('Save')
    await screen.findByRole('button', { name: 'Add note' })
    expect(editVouchNote).toHaveBeenLastCalledWith('page', null)
    click('Add note')
    click('Cancel')
    expect(screen.getByRole('button', { name: 'Add note' })).toHaveFocus()
    expect(screen.queryByLabelText('Public note (optional)')).toBeNull()
  })
  it('links the named voucher to the list and keeps their note plain text', () => {
    const text = '<strong>https://example.com</strong>'
    render(
      <LinkEndorsements
        endorsements={[
          {
            signal: 'vouched',
            users: [{ id: 'one', username: 'alice', vouch_note: { id: 'note', text } }],
          },
        ]}
      />,
    )
    expect(screen.getByText(text)).toBeVisible()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/user/alice/vouched')
  })
  it('removes the reported note by report id', async () => {
    render(<RemoveVouchNote reportId='report' />)
    const remove = screen.getByRole('button', { name: 'Remove note' })
    remove.focus()
    fireEvent.click(remove)
    await waitFor(() => expect(screen.getByText('Note removed.')).toHaveFocus())
    expect(removeReportedVouchNote).toHaveBeenCalledWith('report')
  })
})

describe('Note errors', () => {
  it.each([
    [{ code: 'NOTE_TOO_LONG' }, 'Your note is too long. Shorten it and try again.'],
    [{ code: 'MODERATION_VIOLATION' }, 'This note violates our guidelines. Edit it and try again.'],
    [new ApiError('Vote quota reached', 429, { code: 'QUOTA' }), 'Vote quota reached'],
  ] as const)('keeps text on %o', async (error, message) => {
    vi.mocked(editVouchNote).mockRejectedValueOnce(error)
    render(
      <VouchNoteEditor
        id='one'
        note='Keep'
        disabled={false}
        onSave={vi.fn<() => void>()}
      />,
    )
    fireEvent.click(screen.getByText('Edit note'))
    fireEvent.click(screen.getByText('Save'))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('textbox')).toHaveValue('Keep')
  })
  it('does not blame the safety check when clearing a note fails', async () => {
    vi.mocked(editVouchNote).mockRejectedValueOnce({ status: 503 })
    render(
      <VouchNoteEditor
        id='one'
        note='Keep'
        disabled={false}
        onSave={vi.fn<() => void>()}
      />,
    )
    fireEvent.click(screen.getByText('Edit note'))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } })
    fireEvent.click(screen.getByText('Save'))
    expect(await screen.findByRole('alert')).not.toHaveTextContent('check your note')
  })
  it('opens email recovery without discarding text', async () => {
    const open = vi.fn<() => void>()
    vi.mocked(editVouchNote).mockRejectedValueOnce({ code: 'EMAIL_VERIFICATION_REQUIRED' })
    render(
      <EmailVerificationRecoveryContext value={{ openEmailVerificationRecovery: open }}>
        <VouchNoteEditor
          id='one'
          note='Keep'
          disabled={false}
          onSave={vi.fn<() => void>()}
        />
      </EmailVerificationRecoveryContext>,
    )
    fireEvent.click(screen.getByText('Edit note'))
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(open).toHaveBeenCalledOnce())
    expect(screen.getByRole('textbox')).toHaveValue('Keep')
  })
})

describe('Endorsement punctuation', () => {
  it('separates people when any voucher has a note and keeps ordinary names inline', () => {
    const alice = { id: 'one', username: 'alice' }
    const ben = { id: 'two', username: 'ben' }
    const cam = { id: 'three', username: 'cam' }
    const { rerender } = render(
      <LinkEndorsements
        endorsements={[
          {
            signal: 'vouched',
            users: [
              { ...alice, vouch_note: { id: 'a', text: 'First' } },
              ben,
              { ...cam, vouch_note: { id: 'b', text: 'Last' } },
            ],
          },
        ]}
      />,
    )
    expect(screen.getByRole('listitem').textContent).not.toContain(',')
    expect(screen.getAllByRole('link')).toHaveLength(3)
    expect(screen.getByText('First')).toBeVisible()
    expect(screen.getByText('Last')).toBeVisible()
    rerender(<LinkEndorsements endorsements={[{ signal: 'vouched', users: [alice, ben, cam] }]} />)
    expect(screen.getByRole('listitem').textContent).toContain('@alice, @ben, @cam')
  })
})
