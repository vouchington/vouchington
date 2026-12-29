import { describe, expect, it, vi } from 'vitest'
import { fetchRssFeedItem, fetchRssFeedItemFollowContext, fetchViewedNews } from './rss-feed-items'

const { get } = vi.hoisted(() => ({ get: vi.fn<VitestLooseMock>() }))
vi.mock(
  import('./instance'),
  () => ({ clientApi: { get } }) as unknown as typeof import('./instance'),
)

describe('fetchViewedNews', () => {
  it('passes the article limit and abort signal to the session collection', async () => {
    const signal = new AbortController().signal
    await fetchViewedNews(5, signal)
    expect(get).toHaveBeenCalledExactlyOnceWith('/api/v1/users/me/rss-feed-items/viewed', {
      searchParams: { limit: 5, media_type: 'article' },
      signal,
    })
  })
})

describe('RSS dialog reads', () => {
  it.each([
    ['article', fetchRssFeedItem, '/api/v1/rss-feed-items/a%2Fb'],
    [
      'follow context',
      fetchRssFeedItemFollowContext,
      '/api/v1/rss-feed-items/a%2Fb/follow-context',
    ],
  ] as const)('encodes the item ID and forwards cancellation for %s', async (_, read, path) => {
    get.mockClear()
    const signal = new AbortController().signal
    await read('a/b', signal)
    expect(get).toHaveBeenCalledExactlyOnceWith(path, { signal })
  })
})
