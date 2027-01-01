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

function submit(address: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Vouch for a link' }))
  expect(screen.getByRole('dialog')).toBeVisible()
  const field = screen.getByRole('textbox')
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
      vouches: { count: 1, viewer_vouch_url_id: 'page' },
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

  it('removes a vouch, focuses the next row and restores the link', async () => {
    const results = ['first', 'second'].map(id => ({
      id,
      url: `https://example.com/${id}`,
      hostname: 'example.com',
      title: id,
      description: null,
      created_at: '2026-06-01T00:00:00Z',
    }))
    render(
      <VouchedLinks
        query=''
        sort='newest'
        initialData={{
          results,
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    const button = screen.getAllByRole('button', { name: 'Remove' })[0]!
    button.focus()
    fireEvent.click(button)
    await waitFor(() =>
      expect(screen.getByText('second').closest('[data-focus-row]')).toHaveFocus(),
    )
    expect(screen.queryByRole('link', { name: 'first' })).toBeNull()
    expect(unbookmarkEntity).toHaveBeenCalledWith('url', 'first', 'vouch')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('link', { name: 'first' })).toBeVisible()
    expect(bookmarkEntity).toHaveBeenCalledWith('url', 'first', 'vouch')
  })

  it.each([
    ['https://example.com/a', 'https://example.com/a'],
    ['  example.com/a  ', 'https://example.com/a'],
  ])('vouches for %j and refreshes the list', async (typed, sent) => {
    render(<VouchLinkButton />)
    submit(typed)
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce())
    expect(vouchForLink).toHaveBeenCalledWith(sent)
    expect(screen.getByRole('status')).toHaveTextContent('Example')
    expect(screen.getByRole('link', { name: 'Vouched links' })).toHaveAttribute(
      'href',
      '/my/urls/vouched',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('textbox')).toHaveValue(typed)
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
})
