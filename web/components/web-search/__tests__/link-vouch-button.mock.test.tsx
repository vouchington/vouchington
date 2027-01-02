import { ProfileVouches } from '../profile-vouches'
import { link } from '@/test-helpers/components/web-search-link'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { useOptionalAuth } from '@/lib/auth/context'
import { EmailVerificationRecoveryContext } from '@/lib/email-verification-recovery-context'
import type { WebSearchResponseBody, WebSearchResultItem } from '@/types/api-responses'
import { WebSearchListClient } from '../web-search-list-client'

vi.mock(import('@/lib/api/client/bookmarks'), async importOriginal => ({
  ...(await importOriginal()),
  bookmarkEntity: vi.fn<VitestLooseMock>(),
  unbookmarkEntity: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/context'), async importOriginal => ({
  ...(await importOriginal()),
  useOptionalAuth: vi.fn<VitestLooseMock>(),
}))

function signInAs(id: string) {
  vi.mocked(useOptionalAuth).mockReturnValue({
    currentUser: { id },
    isAuthenticated: true,
  } as unknown as ReturnType<typeof useOptionalAuth>)
}

const openRecovery = vi.fn<() => void>()

function list(...results: WebSearchResultItem[]) {
  const initialData: WebSearchResponseBody = {
    results,
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  }
  return (
    <EmailVerificationRecoveryContext value={{ openEmailVerificationRecovery: openRecovery }}>
      <WebSearchListClient
        initialData={initialData}
        query='example'
        scope='web'
      />
    </EmailVerificationRecoveryContext>
  )
}

describe('LinkVouchButton in the results list', () => {
  beforeEach(() => {
    vi.mocked(bookmarkEntity).mockReset()
    vi.mocked(unbookmarkEntity).mockReset()
    openRecovery.mockReset()
    signInAs('me')
  })

  it('vouches, then takes the vouch back', async () => {
    render(list(link('url-1', null, 2)))
    const toggle = screen.getByRole('button', { name: 'Vouch for url-1' })
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'true'))
    expect(toggle).toHaveAccessibleName('Vouched for url-1')
    expect(bookmarkEntity).toHaveBeenCalledWith('url', 'url-1', 'vouch')
    expect(screen.getByText(/^3 /u)).toBeInTheDocument()

    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'false'))
    expect(unbookmarkEntity).toHaveBeenCalledWith('url', 'url-1', 'vouch')
    expect(screen.getByText(/^2 /u)).toBeInTheDocument()
  })

  it('keeps every address of one page in step, and leaves other pages alone', async () => {
    const { promise, resolve } = Promise.withResolvers<never>()
    vi.mocked(bookmarkEntity).mockReturnValue(promise)
    render(list(link('page', null, 2), link('variant', null, 2, 'page'), link('other', null, 0)))
    const page = screen.getByRole('button', { name: 'Vouch for page' })
    const variant = screen.getByRole('button', { name: 'Vouch for variant' })
    const other = screen.getByRole('button', { name: 'Vouch for other' })

    fireEvent.click(variant)
    await waitFor(() => expect(page).toBeDisabled())
    expect(other).toBeEnabled()
    resolve(undefined as never)
    await waitFor(() => expect(page).toHaveAttribute('aria-pressed', 'true'))
    expect(variant).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByText(/^3 /u)).toHaveLength(2)
    expect(other).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(page)
    await waitFor(() => expect(variant).toHaveAttribute('aria-pressed', 'false'))
    expect(page).toHaveAttribute('aria-pressed', 'false')
    expect(unbookmarkEntity).toHaveBeenCalledWith('url', 'variant', 'vouch')
    expect(screen.getAllByText(/^2 /u)).toHaveLength(2)
  })

  it.each([
    { change: 'vouch', before: null, after: 'url-1', startCount: 2, staleCount: 7, shown: /^8 /u },
    {
      change: 'removal',
      before: 'url-1',
      after: null,
      startCount: 3,
      staleCount: 7,
      shown: /^6 /u,
    },
  ])(
    'keeps a saved $change when a refresh that read before it arrives late, then follows newer data',
    async ({ before, after, startCount, staleCount, shown }) => {
      vi.mocked(bookmarkEntity).mockResolvedValue(undefined as never)
      vi.mocked(unbookmarkEntity).mockResolvedValue(undefined)
      const pressed = String(after !== null)
      const { rerender } = render(list(link('url-1', before, startCount)))
      const toggle = screen.getByRole('button', { name: /url-1/u })
      fireEvent.click(toggle)
      await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', pressed))

      rerender(list(link('url-1', before, staleCount)))
      expect(toggle).toHaveAttribute('aria-pressed', pressed)
      expect(screen.getByText(shown)).toBeInTheDocument()

      rerender(list(link('url-1', after, 9)))
      expect(toggle).toHaveAttribute('aria-pressed', pressed)
      expect(screen.getByText(/^9 /u)).toBeInTheDocument()

      rerender(list(link('url-1', before, 10)))
      expect(toggle).toHaveAttribute('aria-pressed', String(before !== null))
      expect(screen.getByText(/^10 /u)).toBeInTheDocument()
    },
  )

  it.each([
    { before: null, refreshed: null, shown: /^8 /u },
    { before: 'url-1', refreshed: 'url-1', shown: /^6 /u },
    { before: null, refreshed: 'url-1', shown: /^7 /u },
  ])(
    'applies a change to numbers refreshed while it was saving ($before, then $refreshed)',
    async ({ before, refreshed, shown }) => {
      const { promise, resolve } = Promise.withResolvers<never>()
      vi.mocked(bookmarkEntity).mockReturnValue(promise)
      vi.mocked(unbookmarkEntity).mockReturnValue(promise)
      const { rerender } = render(list(link('url-1', before, 2)))
      const toggle = screen.getByRole('button', { name: /url-1/u })
      fireEvent.click(toggle)
      await waitFor(() => expect(toggle).toBeDisabled())
      rerender(list(link('url-1', refreshed, 7)))
      resolve(undefined as never)
      await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', String(before === null)))
      await waitFor(() => expect(screen.getByText(shown)).toBeInTheDocument())
      expect(toggle).toBeEnabled()
    },
  )

  it('drops a saved vouch when the page refreshes for another viewer', async () => {
    vi.mocked(bookmarkEntity).mockResolvedValue(undefined as never)
    const { rerender } = render(list(link('url-1', null, 2)))
    const toggle = screen.getByRole('button', { name: 'Vouch for url-1' })
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'true'))

    signInAs('another')
    rerender(list(link('url-1', null, 3)))
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText(/^3 /u)).toBeInTheDocument()
  })

  it('shows a capped count with a plus, before and after a vouch', async () => {
    const popular = link('url-1', null, 100)
    popular.vouches.count_capped = true
    render(list(popular))
    expect(screen.getByText('100+ people vouched')).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Vouch for url-1' })
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getByText('100+ people vouched')).toBeInTheDocument()
  })

  it('opens email verification when the vouch needs it', async () => {
    vi.mocked(bookmarkEntity).mockRejectedValue({ code: 'EMAIL_VERIFICATION_REQUIRED' })
    render(list(link('url-1', null, 2)))
    const toggle = screen.getByRole('button', { name: 'Vouch for url-1' })
    fireEvent.click(toggle)
    await waitFor(() => expect(openRecovery).toHaveBeenCalledOnce())
    await waitFor(() => expect(toggle).toBeEnabled())
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(bookmarkEntity).toHaveBeenCalledOnce()
  })

  it('keeps the vouch off when the save fails', async () => {
    vi.mocked(bookmarkEntity).mockRejectedValue(new Error('offline'))
    render(list(link('url-1', null, 2)))
    const toggle = screen.getByRole('button', { name: 'Vouch for url-1' })
    fireEvent.click(toggle)
    await waitFor(() => expect(bookmarkEntity).toHaveBeenCalledOnce())
    await waitFor(() => expect(toggle).toBeEnabled())
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText(/^2 /u)).toBeInTheDocument()
    expect(openRecovery).not.toHaveBeenCalled()
  })

  it('keeps one row busy while another row finishes', async () => {
    vi.mocked(bookmarkEntity).mockImplementation((_type, id) =>
      id === 'slow' ? new Promise<never>(() => {}) : Promise.resolve(undefined as never),
    )
    render(list(link('slow', null, 0), link('fast', null, 0)))
    const slow = screen.getByRole('button', { name: 'Vouch for slow' })
    const fast = screen.getByRole('button', { name: 'Vouch for fast' })
    fireEvent.click(slow)
    fireEvent.click(fast)
    await waitFor(() => expect(fast).toHaveAttribute('aria-pressed', 'true'))
    expect(fast).toBeEnabled()
    expect(slow).toBeDisabled()
  })
})

describe('Profile vouches', () => {
  beforeEach(() => signInAs('me'))

  it.each(['me', 'another'])(
    'only hides the removed note on the viewer’s own profile (%s)',
    async authorId => {
      vi.mocked(unbookmarkEntity).mockResolvedValue(undefined)
      render(
        <ProfileVouches
          authorId={authorId}
          returnHref='/'
          rows={[
            {
              id: 'page',
              title: 'Example',
              url: 'https://example.com',
              hostname: 'example.com',
              description: null,
              created_at: '2026-01-01T00:00:00Z',
              note: 'My reason',
              note_id: 'note',
              vouches: { count: 2, count_capped: false, viewer_vouch_url_id: 'page' },
            },
          ]}
        />,
      )
      expect(screen.getByText('My reason')).toBeVisible()
      const toggle = screen.getByRole('button', { pressed: true })
      fireEvent.click(toggle)
      await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'false'))
      expect(Boolean(screen.queryByText('My reason'))).toBe(authorId !== 'me')
      fireEvent.click(toggle)
      await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'true'))
      expect(Boolean(screen.queryByText('My reason'))).toBe(authorId !== 'me')
    },
  )
})
