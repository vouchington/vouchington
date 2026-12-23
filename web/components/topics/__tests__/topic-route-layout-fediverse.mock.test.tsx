import '@/test-helpers/i18n/mock-json-messages'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TopicRouteLayout } from '../topic-route-layout'
import { makeTopic } from '@/test-helpers/api-responses/topics'
import { makeAsideUser } from '@/test-helpers/aside-user'
import { headers } from 'next/headers'
import { getMembership, getTopic, getTopicFollowContext } from '@/lib/api/server'
import { getFediverseInstance } from '@/lib/api/server/fediverse'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getHostnames } from '@/lib/api/server/hostnames'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import type { TopicDetailLayoutProps } from '../topic-detail-layout'
import {
  emptyHostnames,
  emptyRssFeeds,
  makeTopicData,
  makeRssFeed,
} from '../../../test-helpers/components/topics/topic-route-layout-fixtures'

vi.mock(import('next/navigation'), () => ({
  ...navMockModule,
  notFound: vi.fn<typeof import('next/navigation').notFound>(() => {
    throw new Error('notFound')
  }),
}))
vi.mock(import('@/lib/navigation/intents/nav-intent-provider'), () => ({
  SetNavIntent: () => null,
}))
vi.mock(import('next/headers'), () => ({
  headers: vi.fn<VitestLooseMock>(
    async () => new Headers({ 'x-pathname': '/topic/level1techs/posts' }),
  ),
}))

const captureDetailProps = vi.fn<(value: TopicDetailLayoutProps) => void>()

vi.mock(import('@/lib/api/server'), () => ({
  getTopicFollowContext: vi.fn<VitestLooseMock>().mockResolvedValue(null),
  getTopic: vi.fn<VitestLooseMock>(),
  getMembership: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server/fediverse'), () => ({
  getFediverseInstance: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server/hostnames'), () => ({ getHostnames: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server/rss-feeds'), () => ({ getRssFeeds: vi.fn<VitestLooseMock>() }))
vi.mock(
  import('../topic-route-asides'),
  () => ({ TopicRouteAsides: () => <div /> }) as unknown as typeof import('../topic-route-asides'),
)
vi.mock(
  import('../topic-follow-context'),
  () => ({ default: async () => null }) as unknown as typeof import('../topic-follow-context'),
)
vi.mock(import('../topic-detail-layout'), () => ({
  TopicDetailLayout: (props: TopicDetailLayoutProps) => {
    captureDetailProps(props)
    return <div />
  },
}))
vi.mock(
  import('@/components/page-with-aside'),
  () =>
    ({
      PageWithAside: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    }) as unknown as typeof import('@/components/page-with-aside'),
)

describe('TopicRouteLayout detail props', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    captureDetailProps.mockClear()
    vi.mocked(getCurrentUser).mockResolvedValue(null)
    vi.mocked(getHostnames).mockResolvedValue(
      emptyHostnames as Awaited<ReturnType<typeof getHostnames>>,
    )
    vi.mocked(getRssFeeds).mockResolvedValue(
      emptyRssFeeds as Awaited<ReturnType<typeof getRssFeeds>>,
    )
  })

  it.each([
    ['topic', 'card', 'posts'],
    ['topic', 'topic', 'reviews'],
    ['topic', 'topic', 'referral-links'],
  ] as const)(
    'rejects %s data on /%s/id/%s before starting side requests',
    async (type, topicType, section) => {
      vi.mocked(getCurrentUser, { partial: true }).mockResolvedValue(makeAsideUser())
      vi.mocked(headers).mockResolvedValueOnce(
        new Headers({ 'x-pathname': `/${topicType}/id/${section}` }),
      )
      vi.mocked(getTopic).mockResolvedValue(
        makeTopicData(type) as unknown as Awaited<ReturnType<typeof getTopic>>,
      )
      await expect(TopicRouteLayout({ id: 'id', topicType, children: null })).rejects.toThrow(
        'notFound',
      )
      expect(vi.mocked(getRssFeeds)).not.toHaveBeenCalled()
    },
  )
  it('rejects a missing fediverse instance before returning a layout', async () => {
    vi.mocked(getTopic).mockResolvedValue(
      makeTopicData('fediverse_instance') as unknown as Awaited<ReturnType<typeof getTopic>>,
    )
    vi.mocked(getRssFeeds).mockResolvedValue(
      emptyRssFeeds as Awaited<ReturnType<typeof getRssFeeds>>,
    )
    vi.mocked(getFediverseInstance).mockResolvedValue(null)
    await expect(
      TopicRouteLayout({ id: 'id', topicType: 'fediverse_instance', children: null }),
    ).rejects.toThrow('notFound')
    expect(getFediverseInstance).toHaveBeenCalledWith('topic-1')
  })
  it('starts follow context, both feed reads and membership together and only waits for the own feed', async () => {
    vi.mocked(getCurrentUser, { partial: true }).mockResolvedValue(makeAsideUser())
    vi.mocked(headers).mockResolvedValueOnce(new Headers({ 'x-pathname': '/source/test/latest' }))
    vi.mocked(getTopic).mockResolvedValue(
      makeTopicData() as unknown as Awaited<ReturnType<typeof getTopic>>,
    )
    const feeds = Promise.withResolvers<Awaited<ReturnType<typeof getRssFeeds>>>()
    const own = Promise.withResolvers<Awaited<ReturnType<typeof getRssFeeds>>>()
    const membership = Promise.withResolvers<Awaited<ReturnType<typeof getMembership>>>()
    const started = Promise.withResolvers<void>()
    vi.mocked(getRssFeeds).mockReturnValueOnce(feeds.promise).mockReturnValueOnce(own.promise)
    vi.mocked(getMembership).mockImplementationOnce(() => {
      started.resolve()
      return membership.promise
    })
    const page = TopicRouteLayout({ id: 'test', topicType: 'rss_feed', children: null })
    const [layout] = await Promise.all([
      page,
      started.promise.then(() => {
        expect(getTopicFollowContext).toHaveBeenCalledWith('topic-1')
        expect(vi.mocked(getRssFeeds)).toHaveBeenCalledTimes(2)
        return own.resolve(makeRssFeed('video') as Awaited<ReturnType<typeof getRssFeeds>>)
      }),
    ])
    render(layout)
    expect(captureDetailProps.mock.lastCall?.[0]?.displayName).toContain('Video')
    feeds.resolve(emptyRssFeeds as Awaited<ReturnType<typeof getRssFeeds>>)
    membership.resolve({ membership: null } as Awaited<ReturnType<typeof getMembership>>)
    expect(getMembership).toHaveBeenCalledOnce()
  })
  it('seeds an unfollowed topic when detail omits an empty bookmark map', async () => {
    vi.mocked(getCurrentUser, { partial: true }).mockResolvedValue(makeAsideUser())
    vi.mocked(getTopic, { partial: true }).mockResolvedValue({
      topic: makeTopic({ topic_type: 'topic', slug: 'level1techs' }),
    })
    render(await TopicRouteLayout({ id: 'level1techs', topicType: 'topic', children: null }))
    expect(captureDetailProps.mock.lastCall?.[0]?.isFollowing).toBe(false)
  })

  it('loads dedicated detail by canonical topic id and projects public sidecars', async () => {
    const topicData = makeTopicData('fediverse_instance')
    vi.mocked(getTopic).mockResolvedValue(
      topicData as unknown as Awaited<ReturnType<typeof getTopic>>,
    )
    vi.mocked(getFediverseInstance).mockResolvedValue({
      topic: topicData.topic,
      fediverse_instance: {
        software: 'mastodon',
        protocol: 'activitypub',
        nodeinfo_software_version: '4.4.0',
        total_users: 1200,
        monthly_active_users: 340,
        is_open_for_registrations: true,
      },
      topic_election: null,
      hostname_election: {
        __entity_type: 'hostname_election',
        id: 'hostname-1',
        votes_score_net: 10,
        votes_count_up: 12,
        votes_count_down: 2,
      },
    } as Awaited<ReturnType<typeof getFediverseInstance>>)

    render(
      await TopicRouteLayout({
        id: 'instance-slug',
        topicType: 'fediverse_instance',
        children: <div />,
      }),
    )

    expect(getFediverseInstance).toHaveBeenCalledWith(topicData.topic.id)
    expect(captureDetailProps.mock.lastCall?.[0]?.fediverseInstance).toMatchObject({
      software: 'mastodon',
    })
    expect(captureDetailProps.mock.lastCall?.[0]?.hostnameElection).toMatchObject({
      votes_score_net: 10,
    })
  })
})
