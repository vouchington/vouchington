import '@/test-helpers/next-navigation.mock-support'
import { render, screen, fireEvent } from '@testing-library/react'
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
    fireEvent.change(field, { target: { value: 'Changed' } })
    click('Save')
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t check your note.')
    expect(field).toHaveValue('Changed')
    click('Save')
    await screen.findByRole('button', { name: 'Edit note' })
    expect(screen.getByText('Changed')).toBeVisible()
    expect(editVouchNote).toHaveBeenCalledWith('page', 'Changed')
    click('Edit note')
    fireEvent.change(screen.getByLabelText('Public note (optional)'), { target: { value: ' ' } })
    click('Save')
    await screen.findByRole('button', { name: 'Add note' })
    expect(editVouchNote).toHaveBeenLastCalledWith('page', null)
    click('Add note')
    click('Cancel')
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
    fireEvent.click(screen.getByRole('button', { name: 'Remove note' }))
    expect(await screen.findByText('Note removed.')).toBeVisible()
    expect(removeReportedVouchNote).toHaveBeenCalledWith('report')
  })
})
