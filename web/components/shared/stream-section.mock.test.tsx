import '@/test-helpers/i18n/mock-json-messages'
import type { ReactNode } from 'react'
import { captureException } from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { notFound } from 'next/navigation'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PopularCommunitiesAside } from '@/components/asides/popular-communities-aside'
import { RecommendedTopicsAside } from '@/components/asides/recommended-topics-aside'
import { TrendingTopicsAside } from '@/components/asides/trending-topics-aside'
import PostFollowContext from '@/components/posts/post-follow-context'
import { TopicCategoryTagsAside } from '@/components/tags/topic-category-tags-aside'
import { TopicPublisherTypesAside } from '@/components/tags/topic-publisher-types-aside'
import { TopicUrlTagAside } from '@/components/tags/topic-url-tag-aside'
import { TopicRouteSources } from '@/components/topics/topic-route-sources'
import {
  getCommunities,
  getPostFollowContext,
  getRecommendedTopics,
  getTopicRelationPreview,
  getTrendingTopics,
} from '@/lib/api/server'
import { getHostnames } from '@/lib/api/server/hostnames'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { makeTopic } from '@/test-helpers/api-responses/topics'

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server'), () => ({
  getCommunities: vi.fn<VitestLooseMock>(),
  getPostFollowContext: vi.fn<VitestLooseMock>(),
  getRecommendedTopics: vi.fn<VitestLooseMock>(),
  getTopicRelationPreview: vi.fn<VitestLooseMock>(),
  getTrendingTopics: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server/hostnames'), () => ({ getHostnames: vi.fn<VitestLooseMock>() }))
// These load code on demand, and no failed section renders them.
vi.mock(import('@/components/tags/manage-tags-dialog'), () => ({ ManageTagsDialog: () => <div /> }))

const topic = makeTopic({ topic_type: 'rss_feed' })

// `signedOut` is false for a section that reads nothing without a session.
const sections: Array<{
  name: string
  read: () => unknown
  context: string
  signedOut: boolean
  section: () => Promise<ReactNode>
}> = [
  {
    name: 'popular communities',
    read: () => getCommunities,
    context: 'popular-communities',
    signedOut: true,
    section: () => PopularCommunitiesAside(),
  },
  {
    name: 'trending topics',
    read: () => getTrendingTopics,
    context: 'trending-topics',
    signedOut: true,
    section: () => TrendingTopicsAside(),
  },
  {
    name: 'topic category tags',
    read: () => getTopicRelationPreview,
    context: 'topic-category-tags',
    signedOut: true,
    section: () => TopicCategoryTagsAside({ topic, isAuthenticated: true }),
  },
  {
    name: 'topic publisher types',
    read: () => getTopicRelationPreview,
    context: 'topic-publisher-types',
    signedOut: true,
    section: () => TopicPublisherTypesAside({ topic, isAuthenticated: true }),
  },
  {
    name: 'topic URL tags',
    read: () => getTopicRelationPreview,
    context: 'topic-url-tag',
    signedOut: true,
    section: () =>
      TopicUrlTagAside({
        topic,
        isAuthenticated: true,
        predicate: 'landing_page',
        segment: 'landing_page',
        title: 'Landing page',
      }),
  },
  {
    name: 'recommended topics',
    read: () => getRecommendedTopics,
    context: 'recommended-topics',
    signedOut: false,
    section: () => RecommendedTopicsAside(),
  },
  {
    name: 'post follow context',
    read: () => getPostFollowContext,
    context: 'post-follow-context',
    signedOut: false,
    section: () => PostFollowContext({ id: 'post' }),
  },
]

const failWith = (read: () => unknown, failure: unknown) =>
  vi.mocked(read() as () => Promise<unknown>).mockRejectedValue(failure)

const signIn = () =>
  vi.mocked(getCurrentUser).mockResolvedValue({ id: 'viewer', roles: [] } as never)

async function expectInlineError(node: ReactNode) {
  const t = await getTranslations()
  const html = renderToStaticMarkup(node)
  expect(html).toContain('role="alert"')
  expect(html).toContain(t('extracted.app.error.somethingWentWrong_ab827e3f'))
}

describe.each(sections)('$name', ({ read, context, section }) => {
  beforeEach(() => {
    vi.resetAllMocks()
  })
  it.each([401, 403, 404, 500])(
    'shows a signed-in viewer an inline error for an API %i and reports it once',
    async status => {
      signIn()
      const failure = new ApiError('unavailable', status)
      failWith(read, failure)

      await expectInlineError(await section())
      expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, { tags: { context } })
    },
  )

  it('passes a Next routing signal on without reporting it', async () => {
    signIn()
    vi.mocked(read() as () => Promise<unknown>).mockImplementation(async () => notFound())

    await expect(section()).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })
    expect(captureException).not.toHaveBeenCalled()
  })
})

// Sections that read for a signed-out page too.
describe.each(sections.filter(entry => entry.signedOut))(
  '$name without a session',
  ({ read, context, section }) => {
    beforeEach(() => {
      vi.resetAllMocks()
      vi.mocked(getCurrentUser).mockResolvedValue(null)
    })

    it.each([401, 403, 404, 500])('is left out and reported for an API %i', async status => {
      const failure = new ApiError('unavailable', status)
      failWith(read, failure)

      await expect(section()).resolves.toBeNull()
      expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, { tags: { context } })
    })
  },
)

describe('topic sources outside a streaming route', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it.each([401, 403, 404, 500])(
    'shows a signed-in viewer an inline error for an API %i and reports it once',
    async status => {
      signIn()
      const failure = new ApiError('unavailable', status)
      vi.mocked(getHostnames).mockRejectedValue(failure)

      const node = await TopicRouteSources({
        topicId: topic.id,
        t: await getTranslations(),
        stream: false,
        rssFeeds: Promise.resolve({ results: [] } as never),
      })

      await expectInlineError(node)
      expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
        tags: { context: 'topic-sources' },
      })
    },
  )
})

describe('home sidebar', () => {
  it('acknowledges an empty home aside but never a missing topic', async () => {
    const read = vi.mocked(getTrendingTopics, { partial: true })
    read.mockResolvedValueOnce({ results: [], topics: {} })
    const empty = await TrendingTopicsAside({ home: true })
    expect(renderToStaticMarkup(empty)).toContain('data-voucha-home-aside="ready"')
    read.mockResolvedValueOnce({
      results: [{ id: 'missing', trending_score: 1, post_tag_count: 1, rss_item_tag_count: 0 }],
      topics: {},
    })
    const incomplete = await TrendingTopicsAside({ home: true })
    expect(renderToStaticMarkup(incomplete)).not.toContain('data-voucha-home-aside')
  })
})
