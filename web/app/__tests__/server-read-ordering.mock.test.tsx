/**
 * Each page must start its independent read while translations are still pending. Translations stay
 * unresolved until the read is observed, so a page that awaits them first never gets there.
 */
import { createTranslator, type Translator } from '@ts-shared/ui-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CommunityMembersPage from '@/app/(communities)/communities/[slug]/members/page'
import EditCrawlerPage from '@/app/(crawlers)/crawler/[id]/edit/page'
import CrawlerDetailPage from '@/app/(crawlers)/crawler/[id]/page'
import ListPage from '@/app/(lists)/list/[id]/page'
import MyReportsPage from '@/app/(my)/my/reports/page'
import NewCopyrightNoticePage from '@/app/(public)/copyright/notices/new/page'
import PlansPage from '@/app/(public)/plans/page'
import ModerationAppealsPage from '@/app/(reports)/appeals/page'
import RssFeedCategoriesPage from '@/app/(rss-feed-categories)/rss-feed-categories/page'
import DomainsPage from '@/app/(topics)/domains/(list)/page'
import DomainsComparePage from '@/app/(topics)/domains/compare/page'
import SourcesPage from '@/app/(topics)/sources/page'
import WebSearchPage from '@/app/(topics)/web-search/page'
import MemberCommunitiesPage from '@/app/(user)/user/[idOrUsername]/communities/member/page'
import UserProfilePage from '@/app/(user)/user/[idOrUsername]/page'
import ReferralLinksPage from '@/app/(user)/user/[idOrUsername]/referral-links/page'
import FollowedRssFeedsPage from '@/app/(user)/user/[idOrUsername]/rss-feeds/following/page'
import NotificationRedirectPage from '@/app/notification-redirect/page'
import {
  COMMUNITY_NEWS_ALL_FILTER,
  CommunityNewsPage,
} from '@/components/communities/community-news-page'
import { FeedPostListPage } from '@/components/feed/feed-post-list-page'
import { FeedReferralLinksListPage } from '@/components/feed/feed-referral-links-list-page'
import { TopicListPage } from '@/components/topics/topic-list-page'
import { renderTopicNewsPage } from '@/components/topics/topic-news-page'
import type { PostFeedRouteConfig, ReferralLinksFeedRouteConfig } from '@/lib/feed-route-configs'
import type { TopicRouteConfig } from '@/lib/route-configs'

const mocks = vi.hoisted(() => ({
  read: vi.fn<(name: string, ...args: unknown[]) => Promise<unknown>>(),
  getCurrentUser: vi.fn<() => Promise<unknown>>(),
  getTranslations: vi.fn<() => Promise<unknown>>(),
}))

function reader(name: string) {
  return (...args: unknown[]) => mocks.read(name, ...args)
}

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: mocks.getTranslations as never,
}))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: (async () => 'en') as never,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mocks.getCurrentUser as never,
}))
vi.mock(
  import('@/lib/api/server'),
  () =>
    ({
      GET_USER_PROFILE_WITH_BIO: {},
      ...Object.fromEntries(
        [
          'getCommunity',
          'getCommunityMembers',
          'getCommunityNews',
          'getCrawler',
          'getMemberPendingModerationReports',
          'getMembership',
          'getPlans',
          'getPostFeed',
          'getRssFeedItems',
          'getTopics',
          'getUserCommunitiesCollection',
          'getUserProfile',
          'getUserRssFeedsCollection',
        ].map(name => [name, reader(name)]),
      ),
    }) as never,
)
vi.mock(import('@/lib/api/server/appeals'), () => ({
  getModerationAppeals: reader('getModerationAppeals') as never,
}))
vi.mock(import('@/lib/api/server/copyright-notices'), () => ({
  getCopyrightJurisdictionAvailabilityServer: reader('getCopyrightAvailability') as never,
}))
vi.mock(import('@/lib/api/server/feeds'), () => ({
  getReferralLinksFeed: reader('getReferralLinksFeed') as never,
}))
vi.mock(import('@/lib/api/server/hostnames'), () => ({
  getHostnames: reader('getHostnames') as never,
  getHostnamesCompare: reader('getHostnamesCompare') as never,
}))
vi.mock(import('@/lib/api/server/lists'), () => ({
  getList: reader('getList') as never,
  getListItems: reader('getListItems') as never,
}))
vi.mock(import('@/lib/api/server/my'), () => ({
  getMyNotificationRedirectTarget: reader('getNotificationTarget') as never,
}))
vi.mock(import('@/lib/api/server/referral-links'), () => ({
  getUserReferralLinksList: reader('getUserReferralLinksList') as never,
}))
vi.mock(import('@/lib/api/server/rss-feed-categories'), () => ({
  getAdminRssFeedCategories: reader('getAdminRssFeedCategories') as never,
}))
vi.mock(import('@/lib/api/server/rss-feeds'), () => ({
  getRssFeeds: reader('getRssFeeds') as never,
}))
vi.mock(import('@/lib/api/server/users'), () => ({
  getUserProfile: reader('getUserProfile') as never,
}))
vi.mock(import('@/lib/api/server/web-search'), () => ({
  getWebSearch: reader('getWebSearch') as never,
}))

const params = <T,>(value: T) => Promise.resolve(value)
const user = params({ idOrUsername: 'sam' })
const slug = params({ slug: 'rewards' })
const noSearch = () => params({})
const id = params({ id: 'entity-1' })

const pages: [string, string, () => unknown][] = [
  ['list', 'getList', () => ListPage({ params: id })],
  ['plans', 'getPlans', () => PlansPage()],
  ['domains', 'getHostnames', () => DomainsPage({ searchParams: noSearch() })],
  [
    'domains compare',
    'getHostnamesCompare',
    () => DomainsComparePage({ searchParams: params({ hostnames: 'example.com' }) }),
  ],
  ['sources', 'getRssFeeds', () => SourcesPage({ searchParams: noSearch() })],
  ['web search', 'getWebSearch', () => WebSearchPage({ searchParams: params({ query: 'cards' }) })],
  [
    'community news',
    'getCommunity',
    () =>
      CommunityNewsPage({
        filter: COMMUNITY_NEWS_ALL_FILTER,
        params: slug,
        searchParams: noSearch(),
      }),
  ],
  ['community members', 'getCommunity', () => CommunityMembersPage({ params: slug })],
  [
    'topic list',
    'getTopics',
    () =>
      TopicListPage({
        config: { pluralPath: 'cards' } as TopicRouteConfig,
        searchParams: noSearch(),
      }),
  ],
  [
    'signed-out topic news',
    'getRssFeedItems',
    () => renderTopicNewsPage({ id: 'topic-1', pathname: '/topic/a/news', searchParams: {} }),
  ],
  [
    'post feed',
    'getPostFeed',
    () =>
      FeedPostListPage({
        config: { feedType: 'any', category: 'posts', path: '/feed/posts' } as PostFeedRouteConfig,
      }),
  ],
  [
    'referral link feed',
    'getReferralLinksFeed',
    () =>
      FeedReferralLinksListPage({
        config: { feedType: 'any' } as unknown as ReferralLinksFeedRouteConfig,
      }),
  ],
  ['user profile', 'getUserProfile', () => UserProfilePage({ params: user })],
  [
    'member communities',
    'getUserCommunitiesCollection',
    () => MemberCommunitiesPage({ params: user }),
  ],
  [
    'followed sources',
    'getUserRssFeedsCollection',
    () => FollowedRssFeedsPage({ params: user, searchParams: noSearch() }),
  ],
  ['user referral links', 'getUserProfile', () => ReferralLinksPage({ params: user })],
  ['crawler', 'getCrawler', () => CrawlerDetailPage({ params: id })],
  ['crawler edit', 'getCrawler', () => EditCrawlerPage({ params: id })],
  [
    'my reports',
    'getMemberPendingModerationReports',
    () => MyReportsPage({ searchParams: noSearch() }),
  ],
  [
    'rss feed categories',
    'getAdminRssFeedCategories',
    () => RssFeedCategoriesPage({ searchParams: noSearch() }),
  ],
  ['appeals', 'getModerationAppeals', () => ModerationAppealsPage({ searchParams: noSearch() })],
  ['new copyright notice', 'getCopyrightAvailability', () => NewCopyrightNoticePage()],
  [
    'notification redirect',
    'getNotificationTarget',
    () => NotificationRedirectPage({ searchParams: params({ notification_id: 'n-1' }) }),
  ],
]

describe('server page read ordering', () => {
  let translations: PromiseWithResolvers<Translator>

  beforeEach(() => {
    translations = Promise.withResolvers<Translator>()
    mocks.getTranslations.mockReset().mockReturnValue(translations.promise)
    mocks.getCurrentUser.mockReset().mockResolvedValue(null)
    mocks.read.mockReset()
  })

  it.each(pages)('%s starts %s before translations resolve', async (_page, name, render) => {
    const started = Promise.withResolvers<void>()
    mocks.read.mockImplementation(async called => {
      if (called === name) started.resolve()
      return null
    })
    // The stub data is empty, so a page may end in notFound, redirect or a render error.
    const page = Promise.resolve(render()).catch(() => undefined)

    await started.promise

    expect(mocks.read.mock.calls.map(([called]) => called)).toContain(name)
    translations.resolve(createTranslator('en', {} as never))
    await page
  })

  it('reads admin-only domain filters after the viewer, without waiting for translations', async () => {
    const viewer = Promise.withResolvers<unknown>()
    const started = Promise.withResolvers<void>()
    mocks.getCurrentUser.mockReturnValue(viewer.promise)
    mocks.read.mockImplementation(async () => {
      started.resolve()
      return null
    })
    const page = Promise.resolve(DomainsPage({ searchParams: params({ blocked: 'true' }) })).catch(
      () => undefined,
    )
    expect(mocks.read).not.toHaveBeenCalled()

    viewer.resolve({ id: 'admin', roles: ['administrator'] })
    await started.promise

    expect(mocks.read).toHaveBeenCalledWith('getHostnames', {
      searchParams: { query: undefined, is_blocked: 'true', is_crawlable: undefined },
    })
    translations.resolve(createTranslator('en', {} as never))
    await page
  })

  it('does not read list items for a list the viewer cannot see', async () => {
    mocks.read.mockResolvedValue(null)
    translations.resolve(createTranslator('en', {} as never))

    await expect(ListPage({ params: id })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')

    expect(mocks.read).not.toHaveBeenCalledWith(
      'getListItems',
      expect.anything(),
      expect.anything(),
    )
  })
})
