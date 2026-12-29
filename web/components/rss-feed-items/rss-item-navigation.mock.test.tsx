import { rssFeedItem } from '@/test-helpers/rss-feed-item-modal'
import type { RssFeedItemResponseBody } from '@/types/api-responses'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useRssItemNavigation } from './rss-item-navigation-context'
import { RssItemNavigation } from './rss-item-navigation'

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<() => string>(() => 'Could not load item'),
}))

const load = vi.hoisted(() =>
  vi.fn<typeof import('@/lib/api/client/rss-feed-items').fetchRssFeedItem>(),
)
vi.mock(import('@/lib/api/client/rss-feed-items'), () => ({ fetchRssFeedItem: load }))

const rendererLoaded = vi.hoisted(() => vi.fn<() => void>())
vi.mock(import('./stepped-rss-article'), () => {
  rendererLoaded()
  return { RssArticle: ({ response }) => <p>{response.rss_feed_item.id}</p> }
})
const initialRendererLoads = rendererLoaded.mock.calls.length

function Controls() {
  const navigation = useRssItemNavigation()
  return (
    <>
      <button
        type='button'
        onClick={() => navigation.push('/news?rss_item=previous')}
      >
        Previous
      </button>
      <button
        type='button'
        onClick={() => navigation.push('/news')}
      >
        Close
      </button>
      {navigation.error}
    </>
  )
}

describe('RSS item navigation', () => {
  it('keeps the article renderer out of the initial navigation imports', () => {
    expect(initialRendererLoads).toBe(0)
  })

  it('ignores a late article after a newer step commits', async () => {
    const first = Promise.withResolvers<RssFeedItemResponseBody>()
    const article = (id: string): RssFeedItemResponseBody => ({
      rss_feed_item: { ...rssFeedItem, id },
      rss_feed_item_election: null,
      content_html: null,
      bookmarks: {},
    })
    load.mockReset().mockReturnValueOnce(first.promise).mockResolvedValueOnce(article('newer'))
    render(
      <RssItemNavigation closeUrl='/news'>
        <Controls />
      </RssItemNavigation>,
    )
    fireEvent.click(screen.getByText('Previous'))
    fireEvent.click(screen.getByText('Previous'))
    expect(await screen.findByText('newer')).toBeVisible()
    await act(async () => {
      first.resolve(article('late'))
      await first.promise
    })
    expect(screen.getByText('newer')).toBeVisible()
  })

  it('keeps the current item after a failed previous request and closes locally', async () => {
    load.mockReset().mockRejectedValue(new Error('offline'))
    render(
      <RssItemNavigation closeUrl='/news'>
        <Controls />
      </RssItemNavigation>,
    )
    fireEvent.click(screen.getByText('Previous'))
    expect(await screen.findByText('Could not load item')).toBeVisible()
    fireEvent.click(screen.getByText('Close'))
    expect(screen.queryByText('Previous')).toBeNull()
    expect(load).toHaveBeenCalledExactlyOnceWith('previous', expect.any(AbortSignal))
  })

  it('closes while a step that never commits is still pending', () => {
    load.mockReset().mockReturnValue(new Promise(() => {}))
    render(
      <RssItemNavigation closeUrl='/news'>
        <Controls />
      </RssItemNavigation>,
    )
    fireEvent.click(screen.getByText('Previous'))
    fireEvent.click(screen.getByText('Close'))
    expect(screen.queryByText('Previous')).toBeNull()
  })

  it('keeps the item and allows another try after the API call times out', async () => {
    load.mockReset().mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'))
    render(
      <RssItemNavigation closeUrl='/news'>
        <Controls />
      </RssItemNavigation>,
    )
    fireEvent.click(screen.getByText('Previous'))
    expect(await screen.findByText('Could not load item')).toBeVisible()
    fireEvent.click(screen.getByText('Previous'))
    expect(load).toHaveBeenCalledTimes(2)
  })
})
