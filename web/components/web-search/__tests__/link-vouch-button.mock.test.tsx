import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { LinkVouchButton } from '../link-vouch-button'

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

function button(urlId: string, viewerVouchUrlId: string | null, count: number) {
  return (
    <LinkVouchButton
      urlId={urlId}
      linkName={urlId}
      vouches={{ count, viewer_vouch_url_id: viewerVouchUrlId }}
      returnHref='/web-search'
    />
  )
}

describe('LinkVouchButton', () => {
  beforeEach(() => {
    vi.mocked(bookmarkEntity).mockReset()
    vi.mocked(unbookmarkEntity).mockReset()
  })

  it('vouches, then takes the vouch back', async () => {
    render(button('url-1', null, 2))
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

  it('removes the vouch from the address the viewer vouched for', async () => {
    render(button('canonical', 'variant', 1))
    const toggle = screen.getByRole('button', { name: 'Vouched for canonical' })
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'false'))
    expect(unbookmarkEntity).toHaveBeenCalledWith('url', 'variant', 'vouch')
  })

  it('keeps the vouch off when the save fails', async () => {
    vi.mocked(bookmarkEntity).mockRejectedValue(new Error('offline'))
    render(button('url-1', null, 2))
    const toggle = screen.getByRole('button', { name: 'Vouch for url-1' })
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toBeEnabled())
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText(/^2 /u)).toBeInTheDocument()
  })

  it('keeps one row busy while another row finishes', async () => {
    vi.mocked(bookmarkEntity).mockImplementation((_type, id) =>
      id === 'slow' ? new Promise<never>(() => {}) : Promise.resolve(undefined as never),
    )
    render(
      <>
        {button('slow', null, 0)}
        {button('fast', null, 0)}
      </>,
    )
    const slow = screen.getByRole('button', { name: 'Vouch for slow' })
    const fast = screen.getByRole('button', { name: 'Vouch for fast' })
    fireEvent.click(slow)
    fireEvent.click(fast)
    await waitFor(() => expect(fast).toHaveAttribute('aria-pressed', 'true'))
    expect(fast).toBeEnabled()
    expect(slow).toBeDisabled()
  })
})
