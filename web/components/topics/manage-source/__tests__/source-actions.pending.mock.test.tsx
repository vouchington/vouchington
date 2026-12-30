import '@/test-helpers/next-navigation.mock-support'
import { toastMock } from '@/test-helpers/components/topics/use-manage-source-page.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { deleteRssFeed, updateRssFeed } from '@/lib/api/client'
import { makeRssFeedResponse } from '@/test-helpers/api-responses'
import { SourceClient } from '../../settings/source-client'

vi.mock(import('@/lib/on-error'), () => ({
  default: (_err: unknown, options: { fallback: string }) => {
    toastMock.error(options.fallback)
    return options.fallback
  },
  onSuccess: (message: string) => toastMock.success(message),
}))

const feed = {
  id: 'feed-1',
  title: 'City news',
  rss_feed_url: { url: 'https://example.com/feed' },
  home_page_url: null,
  is_enabled: true,
  is_discoverable: true,
  last_fetched_at: null,
  etag: null,
  last_modified_at: null,
}

function openSettings() {
  render(
    <SourceClient
      id='topic-1'
      initialData={{ rssFeed: feed, loading: false }}
    />,
  )
}

const button = (name: string) => screen.getByRole('button', { name })

describe('source settings pending actions', () => {
  it.each(['Disable', 'Hide from Discovery'])(
    'locks all conflicting actions until %s settles',
    async action => {
      const pending = Promise.withResolvers<Awaited<ReturnType<typeof updateRssFeed>>>()
      vi.mocked(updateRssFeed).mockReturnValueOnce(pending.promise)
      openSettings()
      fireEvent.click(button(action))
      expect(button(action)).toHaveAttribute('aria-busy', 'true')
      for (const name of [
        'Disable',
        'Hide from Discovery',
        'Delete',
        'Update Source',
        'Trigger Crawl',
      ]) {
        expect(button(name)).toBeDisabled()
      }
      pending.resolve(
        makeRssFeedResponse({
          ...feed,
          is_enabled: action !== 'Disable',
          is_discoverable: action !== 'Hide from Discovery',
        }),
      )
      await waitFor(() =>
        expect(button(action === 'Disable' ? 'Enable' : 'Make Discoverable')).toBeEnabled(),
      )
      expect(button('Update Source')).toBeEnabled()
    },
  )

  it('can dismiss an unsubmitted delete while disabling the feed', async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof updateRssFeed>>>()
    vi.mocked(updateRssFeed).mockReturnValueOnce(pending.promise)
    openSettings()
    fireEvent.click(button('Delete'))
    fireEvent.click(button('Disable'))
    expect(button('Confirm Delete')).toBeDisabled()
    expect(button('Cancel')).toBeEnabled()
    fireEvent.click(button('Cancel'))
    expect(button('Delete')).toBeDisabled()
    expect(button('Update Source')).toBeDisabled()
    expect(updateRssFeed).toHaveBeenCalledTimes(1)
    expect(deleteRssFeed).not.toHaveBeenCalled()

    pending.resolve(makeRssFeedResponse({ ...feed, is_enabled: false }))
    await waitFor(() => expect(button('Enable')).toBeEnabled())
    expect(button('Delete')).toBeEnabled()
  })

  it('holds the delete confirmation through a refusal, then allows dismissal', async () => {
    const pending = Promise.withResolvers<never>()
    vi.mocked(deleteRssFeed).mockReturnValueOnce(pending.promise)
    openSettings()
    fireEvent.click(button('Delete'))
    fireEvent.click(button('Cancel'))
    expect(deleteRssFeed).not.toHaveBeenCalled()
    fireEvent.click(button('Delete'))
    fireEvent.click(button('Confirm Delete'))
    expect(button('Cancel')).toBeDisabled()
    expect(button('Disable')).toBeDisabled()
    expect(button('Update Source')).toBeDisabled()
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeDisabled()
    pending.reject(new Error('offline'))
    await waitFor(() => expect(button('Cancel')).toBeEnabled())
    expect(button('Confirm Delete')).toBeEnabled()
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeEnabled()
    expect(toastMock.error).toHaveBeenCalledWith('Failed to delete source')
    fireEvent.click(button('Cancel'))
    expect(button('Delete')).toBeEnabled()
  })
})
