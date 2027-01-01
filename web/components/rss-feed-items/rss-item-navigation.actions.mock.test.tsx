import * as events from '@/lib/api/client/events'
import { act, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RSS_ITEM_HIDDEN_EVENT } from '@/lib/rss-item-modal'
import { RssItemNavContext } from '@/lib/rss-item-nav-context'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { rssFeedItem } from '@/test-helpers/rss-feed-item-modal'
import { RssFeedItemModalShell } from './rss-feed-item-modal-shell'
import { RssItemNavigation } from './rss-item-navigation'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

const load = vi.hoisted(() =>
  vi.fn<typeof import('@/lib/api/client/rss-feed-items').fetchRssFeedItem>(),
)
vi.mock(import('@/lib/api/client/rss-feed-items'), () => ({ fetchRssFeedItem: load }))
vi.mock(import('./stepped-rss-article'), () => ({
  RssArticle: ({ response, closeUrl }) => {
    const { id } = response.rss_feed_item
    return (
      <RssFeedItemModalShell
        closeUrl={closeUrl}
        currentItemId={id}
        title={id}
      >
        Article {id}
      </RssFeedItemModalShell>
    )
  },
}))

const nav = createNavMock()
describe('RSS dialog input at the URL change', () => {
  const originalUrl = window.location.href
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    window.history.replaceState(null, '', originalUrl)
  })

  function article(id: string) {
    return { rss_feed_item: { ...rssFeedItem, id }, content_html: null }
  }

  function press(key: string) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key }))
  }

  async function step(ids: string[], onAddressChange: () => void) {
    nav.setPathname('/news')
    nav.setSearchParams('rss_item=b')
    const loadMore = vi.fn<() => void>()
    load.mockReset().mockImplementation(async id => article(id))
    await act(async () => {
      render(
        <RssItemNavContext
          value={{ orderedItemIds: ids, hasNextPage: true, loadingMore: false, loadMore }}
        >
          <RssItemNavigation
            itemId='b'
            closeUrl='/news'
            initialResponse={article('b')}
          >
            {null}
          </RssItemNavigation>
        </RssItemNavContext>,
      )
    })
    await screen.findByText('Article b')
    const replace = vi.spyOn(window.history, 'replaceState').mockImplementationOnce((...args) => {
      replace.mockRestore()
      window.history.replaceState(...args)
      onAddressChange()
    })
    await act(async () => {
      press('ArrowRight')
    })
    return loadMore
  }

  it.each([
    ['first', ['b', 'c'], 'Next'],
    ['middle', ['a', 'b', 'c'], 'Previous'],
  ] as const)(
    'returns to the %s article on ArrowLeft as soon as the address changes',
    async (_, ids, focusedButton) => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame'] })
      await step([...ids], () => {
        press('ArrowLeft')
        // The previous article’s frame can run while the return request is pending.
        vi.runAllTimers()
        expect(screen.getByRole('button', { name: 'Previous' })).toHaveFocus()
      })
      vi.runAllTimers()
      expect(window.location.search).toBe('?rss_item=b')
      expect(screen.getByText('Article b')).toBeVisible()
      expect(
        within(screen.getByRole('dialog')).getByRole('button', { name: focusedButton }),
      ).toHaveFocus()
    },
  )

  it.each([
    [/previous/i, 'b'],
    [/next/i, 'd'],
  ])('uses the new neighbour for %s', async (name, expected) => {
    await step(['b', 'c', 'd'], () => screen.getByRole('button', { name }).click())
    expect(load).toHaveBeenNthCalledWith(2, expected, expect.any(AbortSignal))
    expect(screen.getByText(`Article ${expected}`)).toBeVisible()
  })

  it('pairs successful key and button steps and observes the final dismissal', async () => {
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    await step(['b', 'c', 'd'], () => screen.getByRole('button', { name: 'Next' }).click())
    screen.getByRole('button', { name: 'Close' }).click()
    const modal = (type: string, target_id: string, method: string) => [
      { type, target_kind: 'rss_feed_item', target_id, method },
    ]
    expect(queue.mock.calls).toEqual([
      [{ type: 'open', target_kind: 'rss_feed_item', target_id: 'b' }],
      modal('close', 'b', 'key'),
      modal('open', 'c', 'key'),
      modal('close', 'c', 'button'),
      modal('open', 'd', 'button'),
      modal('close', 'd', 'button'),
    ])
  })

  it('advances when the newly addressed article is hidden', async () => {
    await step(['b', 'c', 'd'], () => {
      window.dispatchEvent(new CustomEvent(RSS_ITEM_HIDDEN_EVENT, { detail: { id: 'c' } }))
    })
    expect(screen.getByText('Article d')).toBeVisible()
  })

  it('requests one more page on repeated ArrowRight at the new end', async () => {
    const loadMore = await step(['b', 'c'], () => {
      press('ArrowRight')
      press('ArrowRight')
    })
    expect(loadMore).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledExactlyOnceWith('c', expect.any(AbortSignal))
  })
})
