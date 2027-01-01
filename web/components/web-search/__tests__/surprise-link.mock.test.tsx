import { SurpriseLink } from '../surprise-link'
import { bookmarkEntity } from '@/lib/api/client/bookmarks'
import { getRandomLink } from '@/lib/api/client/random-link'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { describe, expect, it, vi } from 'vitest'
import { link } from '@/test-helpers/components/web-search-link'
vi.mock(
  import('@/lib/auth/context'),
  async importOriginal =>
    ({
      ...(await importOriginal()),
      useOptionalAuth: () => ({ currentUser: null, isAuthenticated: true }),
    }) as unknown as typeof import('@/lib/auth/context'),
)
vi.mock(import('@/lib/api/client/bookmarks'), async importOriginal => ({
  ...(await importOriginal()),
  bookmarkEntity: vi.fn<typeof bookmarkEntity>(),
}))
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
    expect(screen.getByText('No links left to show.')).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Another one' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Vouch for a link' })).toBeVisible()
    expect(getRandomLink).toHaveBeenLastCalledWith('community', 'tea', 'tea')
  })
  it('focuses the message when the first pick is empty', async () => {
    vi.mocked(getRandomLink).mockResolvedValueOnce({ result: null })
    render(
      <SurpriseLink
        scope='community'
        query=''
        returnHref='/web-search?scope=community'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
    expect(await screen.findByText('No links left to show.')).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Another one' })).toBeNull()
  })

  it('offers a retry after a failed read', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Open link' })).toBeVisible()
  })

  it('does not count a pick that arrives after closing as the previous link', async () => {
    const late = Promise.withResolvers<Awaited<ReturnType<typeof getRandomLink>>>()
    vi.mocked(getRandomLink)
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce({ result: link('tea', null, 1) })
    render(
      <SurpriseLink
        scope='community'
        query=''
        returnHref='/web-search?scope=community'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => late.resolve({ result: link('coffee', null, 1) }))
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
    expect(await screen.findByRole('link', { name: 'Open link' })).toBeVisible()
    expect(getRandomLink).toHaveBeenLastCalledWith('community', '', undefined)
  })

  it('waits for a vouch to save before picking again, also after reopening', async () => {
    const save = Promise.withResolvers<Awaited<ReturnType<typeof bookmarkEntity>>>()
    vi.mocked(bookmarkEntity).mockReturnValueOnce(save.promise)
    vi.mocked(getRandomLink)
      .mockReset()
      .mockResolvedValue({ result: link('tea', null, 1) })
    render(
      <SurpriseLink
        scope='community'
        query=''
        returnHref='/web-search?scope=community'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
    await screen.findByRole('link', { name: 'Open link' })
    fireEvent.click(screen.getByRole('button', { name: /^Vouch for/ }))
    const next = screen.getByRole('button', { name: 'Another one' })
    expect(next).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(next)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
    expect(screen.getByRole('link', { name: 'Open link' })).toBeVisible()
    expect(getRandomLink).toHaveBeenCalledTimes(1)

    await act(async () => save.resolve(undefined as never))
    fireEvent.click(screen.getByRole('button', { name: 'Another one' }))
    await screen.findByRole('link', { name: 'Open link' })
    expect(getRandomLink).toHaveBeenCalledTimes(2)
  })

  it('says why when the server limits requests', async () => {
    vi.mocked(getRandomLink).mockRejectedValueOnce(
      new ApiError('Too many requests', 429, { code: 'RATE_LIMITED' }),
    )
    render(
      <SurpriseLink
        scope='community'
        query=''
        returnHref='/web-search?scope=community'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests')
  })
})
