import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  makeCommunitiesSearchResponse,
  makeCommunity,
  makeRssFeed,
  makeTopic,
  makeTopicsSearchResponse,
} from '@/test-helpers/api-responses'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import { readLandingCards } from '../read-landing-cards'

const { mockGet, mockCapture } = vi.hoisted(() => ({
  mockGet: vi.fn<VitestLooseMock>(),
  mockCapture: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server/communities'), async importOriginal => ({
  ...(await importOriginal()),
  getCommunities: mockGet,
}))
vi.mock(import('@/lib/api/server/posts'), async importOriginal => ({
  ...(await importOriginal()),
  getPosts: mockGet,
}))
vi.mock(import('@/lib/api/server/rss-feeds'), async importOriginal => ({
  ...(await importOriginal()),
  getRssFeeds: mockGet,
}))
vi.mock(import('@/lib/api/server/trending-referral-programs'), async importOriginal => ({
  ...(await importOriginal()),
  getTrendingReferralPrograms: mockGet,
}))
vi.mock(
  import('@sentry/nextjs'),
  () => ({ captureException: mockCapture }) as unknown as typeof import('@sentry/nextjs'),
)

const translations = Promise.resolve(defaultTranslator)
const request = () => mockGet.mock.calls[0]![0] as { searchParams: Record<string, unknown> }

describe('readLandingCards', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockCapture.mockReset()
  })

  it('reads the newest reviews with the tag, without the ones the viewer hid', async () => {
    const post = (id: string, title: string | null) => ({
      id,
      title,
      slug: id,
      post_type: 'review',
      created_at: '2026-12-01T00:00:00Z',
      declared_language: 'fr',
    })
    mockGet.mockResolvedValue({
      results: [{ id: 'shown' }, { id: 'hidden' }, { id: 'untitled' }],
      posts: {
        shown: post('shown', 'Mon avis'),
        hidden: post('hidden', 'Hidden'),
        untitled: post('untitled', null),
      },
      bookmarks: { hidden: { hide: true } },
    })

    const cards = await readLandingCards({ kind: 'reviews', tag: 'ai' }, translations)

    expect(request()).toEqual({
      searchParams: { q: '#ai', post_types: 'review', sort: 'new', limit: 3 },
    })
    expect(cards).toEqual([
      expect.objectContaining({
        id: 'shown',
        href: '/review/shown',
        title: 'Mon avis',
        language: expect.objectContaining({ declared_language: 'fr' }),
      }),
      expect.objectContaining({ id: 'untitled', language: undefined }),
    ])
  })

  it('reads the newest experiences of any kind', async () => {
    mockGet.mockResolvedValue({ results: [], posts: {} })
    expect(await readLandingCards({ kind: 'experiences' }, translations)).toEqual([])
    expect(request().searchParams).toEqual({ post_types: 'experience', sort: 'new', limit: 3 })
  })

  it.each([
    ['podcasts', 'podcast'],
    ['channels', 'video'],
  ] as const)('ranks %s among their own type', async (kind, feedType) => {
    const feed = {
      ...makeRssFeed({
        id: 'feed',
        title: 'Ada Weekly',
        topic: { slug: 'ada-weekly', topic_type: 'rss_feed' },
      }),
      feed_type: feedType,
      rss_feed_url: { id: 'url', url: 'https://ada.example/feed.xml' },
      home_page_url: null,
    }
    mockGet.mockResolvedValue({ results: [feed] })

    const cards = await readLandingCards({ kind }, translations)

    expect(request().searchParams).toEqual({
      sort: 'trending',
      feed_type: feedType,
      apply_mutes: true,
      limit: 3,
    })
    expect(cards).toEqual([
      {
        id: 'feed',
        href: '/source/ada-weekly/latest',
        title: expect.stringContaining('Ada Weekly'),
      },
    ])
  })

  it('shows at most three communities, all public', async () => {
    const ids = ['mine', 'a', 'b', 'c', 'd']
    mockGet.mockResolvedValue(
      makeCommunitiesSearchResponse({
        communities: ids.map(id =>
          makeCommunity({ id, slug: id, visibility: id === 'mine' ? 'private' : 'public' }),
        ),
      }),
    )

    const cards = await readLandingCards({ kind: 'communities' }, translations)

    expect(cards?.map(card => card.href)).toEqual([
      '/communities/a',
      '/communities/b',
      '/communities/c',
    ])
    expect(request().searchParams).toMatchObject({ sort: 'members' })
  })

  it('links the programs with the most referral links', async () => {
    const program = makeTopic({
      id: 'program',
      name: 'Harbor',
      slug: 'harbor',
      topic_type: 'referral_program',
    })
    mockGet.mockResolvedValue(makeTopicsSearchResponse({ topics: [program] }))

    expect(await readLandingCards({ kind: 'referral_programs' }, translations)).toEqual([
      { id: 'program', href: '/referral-program/harbor/referral-links', title: 'Harbor' },
    ])
    expect(request().searchParams).toEqual({ limit: 3 })
  })

  it('reports a failed read and leaves the page without cards', async () => {
    mockGet.mockRejectedValue(new Error('down'))
    expect(await readLandingCards({ kind: 'communities' }, translations)).toBeNull()
    expect(mockCapture).toHaveBeenCalledTimes(1)
  })
})
