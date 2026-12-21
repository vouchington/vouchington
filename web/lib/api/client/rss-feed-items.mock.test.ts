import { describe, expect, it, vi } from 'vitest'
import { fetchViewedNews } from './rss-feed-items'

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
