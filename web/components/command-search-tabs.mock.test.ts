import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_RESULTS, searchByTab } from './command-search-data'

const { mockGet } = vi.hoisted(() => ({ mockGet: vi.fn<VitestLooseMock>() }))

vi.mock(
  import('@/lib/api/client/instance'),
  () => ({ clientApi: { get: mockGet } }) as unknown as typeof import('@/lib/api/client/instance'),
)

const signal = new AbortController().signal

/** One response with a match in every group, so a tab that asks the wrong endpoint shows the wrong group. */
const RESPONSES: Record<string, unknown> = {
  '/api/v1/topics': { results: [{ id: 'topic' }], topics: { topic: { id: 'topic' } } },
  '/api/v1/posts': { results: [{ id: 'post' }], posts: { post: { id: 'post' } } },
  '/api/v1/rss-feed-items': { results: [{ id: 'news' }], rss_feed_items: { news: { id: 'news' } } },
  '/api/v1/hostnames': { results: [{ id: 'domain' }], hostnames: { domain: { id: 'domain' } } },
  '/api/v1/search': {
    topics: [],
    posts: [],
    news: [],
    domains: [],
    communities: [],
    people: [{ id: 'person', username: 'typed_ada' }],
  },
}

describe('searchByTab', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockGet.mockImplementation((path: string) => Promise.resolve(RESPONSES[path]))
  })

  it.each([
    ['topics', 'topics', 'topic'],
    ['posts', 'posts', 'post'],
    ['news', 'news', 'news'],
    ['domains', 'domains', 'domain'],
    ['people', 'people', 'person'],
  ] as const)('fills only its own group on the %s tab', async (tab, group, id) => {
    const results = await searchByTab('test', tab, signal)

    expect(results[group]).toEqual([expect.objectContaining({ id })])
    const others = Object.keys(EMPTY_RESULTS).filter(key => key !== group)
    expect(others).not.toEqual([])
    for (const key of others) expect(results[key as keyof typeof EMPTY_RESULTS]).toEqual([])
    expect(mockGet).toHaveBeenCalledTimes(1)
  })

  it.each(['pages', 'all'] as const)('asks the server for nothing on the %s tab', async tab => {
    expect(await searchByTab('test', tab, signal)).toEqual(EMPTY_RESULTS)
    expect(mockGet).not.toHaveBeenCalled()
  })
})
