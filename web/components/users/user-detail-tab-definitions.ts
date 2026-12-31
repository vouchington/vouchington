import type { useTranslations } from '@/lib/i18n/use-translations'
import type { UserMetrics } from '@/types/user-metrics'
import type { UserDetailTab, BuildUserDetailTabsOptions } from './user-detail-tab-types'
import type { TopLevelTabName } from './user-profile-tabs-config'
import { buildContentTab, buildCountTab } from './user-detail-tab-builders'
import { createUserPathname } from '@/lib/links/entity-href'
import { formatCappedCount } from '@/lib/users/format-capped-count'

export function buildUserProfileDropdownItems(
  t: ReturnType<typeof useTranslations>,
  tabName: TopLevelTabName,
  usernameOrId: string,
  metrics: UserMetrics | undefined,
  routeSuffix: string,
  uiLocale: BuildUserDetailTabsOptions['uiLocale'],
  currentFeedType?: string,
): UserDetailTab[] | null {
  if (
    tabName === 'about' ||
    tabName === 'shared' ||
    tabName === 'topics' ||
    tabName === 'communities' ||
    tabName === 'referral-links'
  ) {
    return null
  }

  const userPath = createUserPathname(usernameOrId)

  if (tabName === 'posts') {
    const allPosts: UserDetailTab[] = []
    const allCount =
      (metrics?.count.reviews ?? 0) +
      (metrics?.count.discussions ?? 0) +
      (metrics?.count.comments ?? 0)
    // A sum of lower bounds is a lower bound, so one capped part caps the total.
    const allCapped =
      metrics?.count_capped.reviews ||
      metrics?.count_capped.discussions ||
      metrics?.count_capped.comments ||
      false
    if (allCount > 0 || routeSuffix === '/posts') {
      const allCountDisplay = formatCappedCount(
        allCount,
        allCapped,
        uiLocale,
        metrics?.counts_are_minimum,
      )
      allPosts.push({
        value: 'posts-all',
        label: t('extracted.users.userDetailTabDefinitions.allCount_a58a7734', {
          count: allCountDisplay,
        }),
        href: `${userPath}/posts`,
        routeSuffix: '/posts',
      })
    }
    return [
      ...allPosts,
      ...buildContentTab(
        userPath,
        metrics,
        'discussions',
        t,
        'extracted.users.userDetailTabBuilders.discussionsCount_fb82771e',
        routeSuffix,
        uiLocale,
      ),
      ...buildContentTab(
        userPath,
        metrics,
        'reviews',
        t,
        'extracted.users.userDetailTabBuilders.reviewsCount_7dc3b459',
        routeSuffix,
        uiLocale,
      ),
      ...buildContentTab(
        userPath,
        metrics,
        'comments',
        t,
        'extracted.users.userDetailTabBuilders.commentsCount_147198f2',
        routeSuffix,
        uiLocale,
      ),
    ]
  }
  if (tabName === 'friends') {
    const followingCount = metrics?.count.users_following ?? 0
    const followersCount = metrics?.count.users_followers ?? 0
    return [
      ...buildCountTab(
        followingCount,
        metrics?.count_capped.users_following ?? false,
        'users-following',
        t,
        'extracted.users.userDetailTabBuilders.followingCount_cea8f8cd',
        userPath,
        '/users/following',
        routeSuffix,
        uiLocale,
      ),
      ...buildCountTab(
        followersCount,
        metrics?.count_capped.users_followers ?? false,
        'users-followers',
        t,
        'extracted.users.userDetailTabBuilders.followedByCount_0849e5b9',
        userPath,
        '/users/followers',
        routeSuffix,
        uiLocale,
      ),
    ]
  }
  if (tabName === 'sources') {
    const allCount = metrics?.count.rss_feeds_following ?? 0
    const isOnRssFeedsRoute = routeSuffix.startsWith('/rss-feeds')
    if (allCount > 0 || isOnRssFeedsRoute) {
      return [
        {
          value: 'sources-all',
          label: t('extracted.users.userDetailTabDefinitions.allCount_a58a7734', {
            count: formatCappedCount(
              allCount,
              metrics?.count_capped.rss_feeds_following ?? false,
              uiLocale,
            ),
          }),
          href: `${userPath}/rss-feeds/following`,
          routeSuffix: '/rss-feeds/following',
          active: !currentFeedType,
        },
        {
          value: 'sources-news',
          label: t('extracted.users.userDetailTabDefinitions.news_69752f23'),
          href: `${userPath}/rss-feeds/following?feed_type=article`,
          routeSuffix: '/rss-feeds/following',
          active: currentFeedType === 'article',
        },
        {
          value: 'sources-podcasts',
          label: t('extracted.users.userDetailTabDefinitions.podcasts_6ac749b3'),
          href: `${userPath}/rss-feeds/following?feed_type=podcast`,
          routeSuffix: '/rss-feeds/following',
          active: currentFeedType === 'podcast',
        },
        {
          value: 'sources-videos',
          label: t('extracted.users.userDetailTabDefinitions.videos_c9a96394'),
          href: `${userPath}/rss-feeds/following?feed_type=video`,
          routeSuffix: '/rss-feeds/following',
          active: currentFeedType === 'video',
        },
      ]
    }
  }

  return []
}
