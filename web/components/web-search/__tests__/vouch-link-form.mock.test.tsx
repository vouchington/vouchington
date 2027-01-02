import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { vouchForLink } from '@/lib/api/client/url-vouches'
import { EmailVerificationRecoveryContext } from '@/lib/email-verification-recovery-context'
import { VouchLinkButton } from '../vouch-link-button'
import { VouchedLinks } from '../vouched-links'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'

vi.mock(import('@/lib/api/client/bookmarks'), async original => ({
  ...(await original()),
  bookmarkEntity: vi.fn<VitestLooseMock>(),
  unbookmarkEntity: vi.fn<VitestLooseMock>(),
}))

const mockRefresh = vi.hoisted(() => vi.fn<() => void>())

vi.mock(import('@/lib/api/client/url-vouches'), () => ({
  editVouchNote: vi.fn<VitestLooseMock>(),
  vouchForLink: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  async importOriginal =>
    ({
      ...(await importOriginal()),
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)

function submit(address: string, note?: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Vouch for a link' }))
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
    'Anyone can see the link in Community. Your likes visibility decides who can see your note and that you vouched.',
  )
  const field = screen.getByRole('textbox', { name: 'Web address' })
  if (note)
    fireEvent.change(screen.getByLabelText('Public note (optional)'), { target: { value: note } })
  fireEvent.change(field, { target: { value: address } })
  fireEvent.click(screen.getByRole('button', { name: 'Vouch' }))
  return field
}

describe('VouchLinkButton', () => {
  beforeEach(() => {
    vi.mocked(vouchForLink).mockReset()
    vi.mocked(vouchForLink).mockResolvedValue({
      url_id: 'page',
      title: 'Example',
      vouches: { count: 1, count_capped: false, viewer_vouch_url_id: 'page' },
    })
    mockRefresh.mockReset()
  })

  it('returns signed-out visitors to the same search', () => {
    render(<VouchLinkButton loginReturnHref='/web-search?scope=community&query=test' />)
    const link = screen.getByRole('link', { name: 'Vouch for a link' })
    expect(
      new URL(link.getAttribute('href')!, 'https://example.com').searchParams.get('next'),
    ).toBe('/web-search?scope=community&query=test')
  })

  it('offers the dialog in the title row, with a private subtitle and a site tip after search', async () => {
    render(
      <VouchedLinks
        query=''
        sort='newest'
        initialData={{
          results: [],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    const title = screen.getByRole('heading', { level: 1, name: 'Vouched Links' })
    const open = screen.getByRole('button', { name: 'Vouch for a link' })
    expect(title.parentElement).toContainElement(open)
    expect(
      screen.getByText(
        'Links you vouched for. Your likes visibility decides who else can see them.',
      ),
    ).toBeVisible()
    const hint = screen.getByText('Add site:example.com to search one site.')
    expect(
      screen.getByPlaceholderText('Search by address or title').compareDocumentPosition(hint) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    submit('example.com')
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(2))
  })

  it.each([true, false])(
    'focuses the next row and then the restored row or list (on page: %s)',
    async onPage => {
      const results = ['first', 'second'].map(id => ({
        id,
        url: `https://example.com/${id}`,
        hostname: 'example.com',
        title: id,
        description: null,
        note: 'My note',
        note_id: 'note',
        created_at: '2026-06-01T00:00:00Z',
      }))
      const page = (items: typeof results) => (
        <VouchedLinks
          query=''
          sort='newest'
          initialData={{
            results: items,
            page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
          }}
        />
      )
      const { rerender } = render(page(results))
      const button = screen.getAllByRole('button', { name: 'Remove' })[0]!
      button.focus()
      fireEvent.click(button)
      await waitFor(() =>
        expect(screen.getByText('second').closest('[data-focus-row]')).toHaveFocus(),
      )
      expect(screen.queryByRole('link', { name: 'first' })).toBeNull()
      expect(screen.getByText('Undo restores the vouch without your note.')).toBeVisible()
      expect(unbookmarkEntity).toHaveBeenCalledWith('url', 'first', 'vouch')
      rerender(page(results.slice(1)))
      const undo = screen.getByRole('button', { name: 'Undo' })
      undo.focus()
      mockRefresh.mockImplementationOnce(() => {
        expect(screen.queryByRole('link', { name: 'first' })).toBeNull()
        rerender(page(onPage ? results : results.slice(1)))
      })
      fireEvent.click(undo)
      await waitFor(() =>
        expect(
          onPage
            ? screen.getByText('first').closest('[data-focus-row]')
            : document.querySelector('[data-pw="vouched-links-list"]'),
        ).toHaveFocus(),
      )
      expect(bookmarkEntity).toHaveBeenCalledWith('url', 'first', 'vouch')
    },
  )

  it.each([
    ['https://example.com/a', 'https://example.com/a'],
    ['  example.com/a  ', 'example.com/a'],
    ['mailto:tests+linkvouch@voucha.ai', 'mailto:tests+linkvouch@voucha.ai'],
  ])('vouches for %j and refreshes the list', async (typed, sent) => {
    render(<VouchLinkButton />)
    submit(typed)
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce())
    expect(vouchForLink).toHaveBeenCalledWith(sent)
    const status = screen.getByRole('status')
    expect(status).toContainElement(screen.getByText('You vouched for this link.'))
    expect(status).toContainElement(screen.getByText('Example'))
    expect(screen.getByRole('link', { name: 'Vouched Links' })).toHaveAttribute(
      'href',
      '/my/urls/vouched',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('textbox', { name: 'Web address' })).toHaveValue(typed)
    expect(unbookmarkEntity).toHaveBeenCalledWith('url', 'page', 'vouch')
  })

  it('locks the form while saving and keeps the address after a failure', async () => {
    const { promise, reject } = Promise.withResolvers<never>()
    vi.mocked(vouchForLink).mockReturnValue(promise)
    render(<VouchLinkButton />)
    const field = submit('example.com/a')
    await waitFor(() => expect(field).toBeDisabled())
    reject(new Error('offline'))
    await waitFor(() => expect(field).toBeEnabled())
    expect(field).toHaveValue('example.com/a')
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('opens email verification when the vouch needs it, and keeps the address', async () => {
    const openRecovery = vi.fn<() => void>()
    vi.mocked(vouchForLink).mockRejectedValue({ code: 'EMAIL_VERIFICATION_REQUIRED' })
    render(
      <EmailVerificationRecoveryContext value={{ openEmailVerificationRecovery: openRecovery }}>
        <VouchLinkButton />
      </EmailVerificationRecoveryContext>,
    )
    const field = submit('example.com/a')
    await waitFor(() => expect(openRecovery).toHaveBeenCalledOnce())
    await waitFor(() => expect(field).toBeEnabled())
    expect(field).toHaveValue('example.com/a')
    expect(vouchForLink).toHaveBeenCalledOnce()
  })

  it.each([
    [{ code: 'NOTE_TOO_LONG' }, 'Your note is too long. Shorten it and try again.'],
    [{ code: 'MODERATION_VIOLATION' }, 'This note violates our guidelines. Edit it and try again.'],
    [{ status: 503 }, 'We couldn’t check your note. Try again later.'],
  ] as const)('keeps a draft after %o', async (failure, message) => {
    vi.mocked(vouchForLink).mockRejectedValueOnce(failure)
    render(<VouchLinkButton />)
    submit('example.com', 'My reason')
    expect(await screen.findByText(message)).toBeVisible()
    expect(vouchForLink).toHaveBeenCalledWith('example.com', 'My reason')
    expect(screen.getByLabelText('Public note (optional)')).toHaveValue('My reason')
  })
})
