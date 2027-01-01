import { SurpriseLink } from '../surprise-link'
import { getRandomLink } from '@/lib/api/client/random-link'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { EmailVerificationRecoveryContext } from '@/lib/email-verification-recovery-context'
import type { WebSearchResponseBody, WebSearchResultItem } from '@/types/api-responses'
import { WebSearchListClient } from '../web-search-list-client'

vi.mock(import('@/lib/api/client/bookmarks'), async importOriginal => ({
  ...(await importOriginal()),
  bookmarkEntity: vi.fn<VitestLooseMock>(),
  unbookmarkEntity: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@/lib/auth/context'),
  async importOriginal =>
    ({
      ...(await importOriginal()),
      useOptionalAuth: () => ({ currentUser: null, isAuthenticated: true }),
    }) as unknown as typeof import('@/lib/auth/context'),
)

const openRecovery = vi.fn<() => void>()

function link(
  id: string,
  viewerVouchUrlId: string | null,
  count: number,
  canonicalUrlId: string | null = null,
): WebSearchResultItem {
  return {
    url: {
      __entity_type: 'url',
      id,
      url: `https://example.com/${id}`,
      pathname: `/${id}`,
      search_params: {},
      canonical_url_id: canonicalUrlId,
      hostname: null,
    },
    title: id,
    description: null,
    snippet: null,
    match_type: 'url',
    vouches: { count, viewer_vouch_url_id: viewerVouchUrlId },
    endorsements: [],
  }
}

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

  it('shows the newer state when the page refreshes', async () => {
    const { rerender } = render(list(link('url-1', null, 2)))
    const toggle = screen.getByRole('button', { name: 'Vouch for url-1' })
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'true'))

    rerender(list(link('url-1', null, 7)))
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText(/^7 /u)).toBeInTheDocument()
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

vi.mock(import('@/lib/api/client/random-link'), () => ({
  getRandomLink: vi.fn<typeof getRandomLink>(),
}))

describe('Surprise me', () => {
  it('requests another link with the previous pick, and offers to vouch when empty', async () => {
    vi.mocked(getRandomLink)
      .mockResolvedValueOnce({ result: link('tea', null, 1) })
      .mockResolvedValueOnce({ result: null })
    render(
      <SurpriseLink
        scope='community'
        query='tea'
        returnHref='/web-search?scope=community&query=tea'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
    expect(await screen.findByRole('link', { name: 'Open link' })).toHaveAttribute(
      'href',
      'https://example.com/tea',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Another one' }))
    expect(await screen.findByText('No links left to show.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Vouch for a link' })).toBeVisible()
    expect(getRandomLink).toHaveBeenLastCalledWith('community', 'tea', 'tea')
  })
  it('offers another pick after a failed read', async () => {
    vi.mocked(getRandomLink)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ result: link('tea', null, 1) })
    render(
      <SurpriseLink
        scope='following'
        query=''
        returnHref='/web-search?scope=following'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load a link.')
    fireEvent.click(screen.getByRole('button', { name: 'Another one' }))
    expect(await screen.findByRole('link', { name: 'Open link' })).toBeVisible()
  })
})
