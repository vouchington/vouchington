import '@/test-helpers/i18n/mock-json-messages'
import type { ReactNode } from 'react'
import { captureException } from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { render, screen } from '@testing-library/react'
import { redirect } from 'next/navigation'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getMembership, getTopic } from '@/lib/api/server'
import { getHostnames } from '@/lib/api/server/hostnames'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import {
  emptyHostnames,
  emptyRssFeeds,
  makeTopicData,
} from '../../../test-helpers/components/topics/topic-route-layout-fixtures'
import type { TopicDetailLayoutProps } from '../topic-detail-layout'
import type { TopicRouteAsides } from '../topic-route-asides'
import { TopicRouteLayout } from '../topic-route-layout'
import { TopicRouteSources } from '../topic-route-sources'

const captureDetailProps = vi.fn<(value: TopicDetailLayoutProps) => void>()
const captureAsideProps = vi.fn<(value: Parameters<typeof TopicRouteAsides>[0]) => void>()

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server'), () => ({
  getTopic: vi.fn<VitestLooseMock>(),
  getMembership: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server/rss-feeds'), () => ({ getRssFeeds: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server/hostnames'), () => ({ getHostnames: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server/fediverse'), () => ({
  getFediverseInstance: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: vi.fn<VitestLooseMock>() }))
vi.mock(import('next/headers'), () => ({
  headers: vi.fn<VitestLooseMock>(async () => new Headers({ 'x-pathname': '/source/level1techs' })),
}))
vi.mock(import('@/lib/navigation/intents/nav-intent-provider'), () => ({
  SetNavIntent: () => null,
}))
vi.mock(import('@/components/sources/rss-feed-view-tracker'), () => ({
  RssFeedViewTracker: () => null,
}))
vi.mock(
  import('../topic-follow-context'),
  () => ({ default: () => null }) as unknown as typeof import('../topic-follow-context'),
)
vi.mock(
  import('../topic-route-asides'),
  () =>
    ({
      TopicRouteAsides: (props: Parameters<typeof TopicRouteAsides>[0]) => {
        captureAsideProps(props)
        return null
      },
    }) as unknown as typeof import('../topic-route-asides'),
)
vi.mock(import('../topic-detail-layout'), () => ({
  TopicDetailLayout: (props: TopicDetailLayoutProps) => {
    captureDetailProps(props)
    return <div>{props.children}</div>
  },
}))
vi.mock(
  import('@/components/page-with-aside'),
  () =>
    ({
      PageWithAside: ({ children, aside }: { children: ReactNode; aside: ReactNode }) => (
        <div>
          {aside}
          {children}
        </div>
      ),
    }) as unknown as typeof import('@/components/page-with-aside'),
)

const renderLayout = () =>
  TopicRouteLayout({ id: 'level1techs', topicType: 'rss_feed', children: <p>Page content</p> })

const failDescendantFeeds = (fail: () => never) =>
  vi.mocked(getRssFeeds).mockImplementation(async options => {
    if (options?.searchParams?.include_descendants) fail()
    return emptyRssFeeds as Awaited<ReturnType<typeof getRssFeeds>>
  })

describe('a topic route that does not stream, when the feeds read fails', () => {
  const signedIn = { id: 'viewer', roles: [] } as never

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getTopic).mockResolvedValue(
      makeTopicData('rss_feed') as unknown as Awaited<ReturnType<typeof getTopic>>,
    )
    vi.mocked(getMembership).mockResolvedValue({ membership: null } as never)
    vi.mocked(getHostnames).mockResolvedValue(emptyHostnames as never)
  })

  it.each([
    ['signed-out', 500, null, undefined],
    ['signed-out', 404, null, undefined],
    ['signed-in', 500, signedIn, 'error'],
    ['signed-in', 404, signedIn, 'error'],
  ] as const)(
    'keeps the page for a %s viewer on an API %i',
    async (_, status, user, sourceFollow) => {
      vi.mocked(getCurrentUser).mockResolvedValue(user)
      const failure = new ApiError('unavailable', status)
      failDescendantFeeds(() => {
        throw failure
      })

      render(await renderLayout())

      expect(screen.getByText('Page content')).toBeInTheDocument()
      expect(screen.getByText('News Sources')).toBeInTheDocument()
      // The follow state is unknown, so the header gets no feed to offer a follow button for.
      expect(captureDetailProps.mock.lastCall![0]).toMatchObject({
        rssFeedId: undefined,
        isFollowingRssFeed: undefined,
        sourceFollow,
      })
      // The sources section, with what the layout handed its column.
      const aside = captureAsideProps.mock.lastCall![0]
      const sources = await TopicRouteSources({ ...aside, topicId: aside.topicData.topic.id })
      expect(renderToStaticMarkup(sources)).toContain('role="alert"')
      expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
        tags: { context: 'topic-feeds' },
      })
      expect(getRssFeeds).toHaveBeenCalledTimes(2)
    },
  )

  it('passes a Next routing signal from the read on without reporting it', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null)
    failDescendantFeeds(() => redirect('/login'))

    await expect(renderLayout()).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT'),
    })
    expect(captureException).not.toHaveBeenCalled()
  })
})
