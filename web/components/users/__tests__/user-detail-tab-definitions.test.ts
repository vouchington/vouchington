// @vitest-environment node
import type { Translator } from '@ts-shared/ui-messages'
import type { UserMetrics } from '@/types/user-metrics'
import { describe, expect, it } from 'vitest'
import { buildUserProfileDropdownItems } from '../user-detail-tab-definitions'

const t: Translator = (key, params) => {
  const count = params?.count
  return (typeof count === 'number' || typeof count === 'string') && count ? `${key}:${count}` : key
}

interface UserMetricsOverrides extends Omit<Partial<UserMetrics>, 'count' | 'count_capped'> {
  count?: Partial<UserMetrics['count']>
  count_capped?: Partial<UserMetrics['count_capped']>
}

function makeUserMetrics(overrides: UserMetricsOverrides = {}): UserMetrics {
  return {
    __entity_type: 'user_metrics',
    counts_are_minimum: overrides.counts_are_minimum ?? false,
    id: 'metrics-user-1',
    count: {
      reviews: 0,
      discussions: 0,
      comments: 0,
      users_following: 0,
      users_followers: 0,
      topics_following: 0,
      rss_feeds_following: 0,
      communities_member: 0,
      ...overrides.count,
    },
    count_capped: {
      reviews: false,
      discussions: false,
      comments: false,
      users_following: false,
      users_followers: false,
      topics_following: false,
      rss_feeds_following: false,
      communities_member: false,
      ...overrides.count_capped,
    },
    lists_visible: {
      users_following: true,
      users_followers: true,
      topics_following: true,
      rss_feeds_following: true,
      communities_member: true,
      shares: true,
      vouched_links: true,
    },
    private_count: overrides.private_count,
  }
}

describe('buildUserProfileDropdownItems', () => {
  it.each(['about', 'topics', 'communities', 'referral-links'] as const)(
    'hides dropdown items for %s',
    tabName => {
      expect(buildUserProfileDropdownItems(t, tabName, 'alice', undefined, '', 'en')).toBeNull()
    },
  )

  it('builds post dropdown items from the posts this viewer can see', () => {
    const tabs = buildUserProfileDropdownItems(
      t,
      'posts',
      'alice',
      makeUserMetrics({
        count: {
          reviews: 2,
          discussions: 1,
          comments: 1,
        },
      }),
      '/posts',
      'en',
    )

    expect(tabs).toEqual([
      expect.objectContaining({
        value: 'posts-all',
        label: 'extracted.users.userDetailTabDefinitions.allCount_a58a7734:4',
        href: '/user/alice/posts',
        routeSuffix: '/posts',
      }),
      expect.objectContaining({
        value: 'discussions',
        label: 'extracted.users.userDetailTabBuilders.discussionsCount_fb82771e:1',
        href: '/user/alice/discussions',
      }),
      expect.objectContaining({
        value: 'reviews',
        label: 'extracted.users.userDetailTabBuilders.reviewsCount_7dc3b459:2',
        href: '/user/alice/reviews',
      }),
      expect.objectContaining({
        value: 'comments',
        label: 'extracted.users.userDetailTabBuilders.commentsCount_147198f2:1',
        href: '/user/alice/comments',
      }),
    ])
  })

  it.each([
    [false, '1,000'],
    [true, '1,000+'],
  ] as const)('formats profile totals with minimum=%s', (minimum, display) => {
    const tabs = buildUserProfileDropdownItems(
      t,
      'posts',
      'alice',
      makeUserMetrics({
        counts_are_minimum: minimum,
        count: { reviews: 1000 },
      }),
      '/posts',
      'en',
    )

    expect(tabs).toEqual([
      expect.objectContaining({
        value: 'posts-all',
        label: `extracted.users.userDetailTabDefinitions.allCount_a58a7734:${display}`,
      }),
      expect.objectContaining({
        value: 'reviews',
        label: `extracted.users.userDetailTabBuilders.reviewsCount_7dc3b459:${display}`,
        href: '/user/alice/reviews',
      }),
    ])
  })

  it('shows a capped count as a compact count with a plus sign', () => {
    const tabs = buildUserProfileDropdownItems(
      t,
      'posts',
      'alice',
      makeUserMetrics({
        count: { reviews: 1000, comments: 3 },
        count_capped: { reviews: true },
      }),
      '/posts',
      'en',
    )

    expect(tabs).toEqual([
      expect.objectContaining({
        value: 'posts-all',
        label: 'extracted.users.userDetailTabDefinitions.allCount_a58a7734:1K+',
      }),
      expect.objectContaining({
        value: 'reviews',
        label: 'extracted.users.userDetailTabBuilders.reviewsCount_7dc3b459:1K+',
      }),
      expect.objectContaining({
        value: 'comments',
        label: 'extracted.users.userDetailTabBuilders.commentsCount_147198f2:3',
      }),
    ])
  })

  it('keeps an active zero-count friends tab visible', () => {
    expect(
      buildUserProfileDropdownItems(
        t,
        'friends',
        'alice',
        makeUserMetrics(),
        '/users/followers',
        'en',
      ),
    ).toEqual([
      expect.objectContaining({
        value: 'users-followers',
        label: 'extracted.users.userDetailTabBuilders.followedByCount_0849e5b9:0',
        href: '/user/alice/users/followers',
      }),
    ])
  })

  it('builds source feed type filters and active state from the current feed type', () => {
    const tabs = buildUserProfileDropdownItems(
      t,
      'sources',
      'alice',
      makeUserMetrics({
        counts_are_minimum: true,
        count: {
          rss_feeds_following: 7,
        },
      }),
      '/rss-feeds/following',
      'en',
      'podcast',
    )

    expect(tabs).toEqual([
      expect.objectContaining({
        value: 'sources-all',
        label: 'extracted.users.userDetailTabDefinitions.allCount_a58a7734:7',
        active: false,
        href: '/user/alice/rss-feeds/following',
      }),
      expect.objectContaining({
        value: 'sources-news',
        active: false,
        href: '/user/alice/rss-feeds/following?feed_type=article',
      }),
      expect.objectContaining({
        value: 'sources-podcasts',
        active: true,
        href: '/user/alice/rss-feeds/following?feed_type=podcast',
      }),
      expect.objectContaining({
        value: 'sources-videos',
        active: false,
        href: '/user/alice/rss-feeds/following?feed_type=video',
      }),
    ])
  })

  it('returns no source filters when counts are empty and the route is outside sources', () => {
    expect(
      buildUserProfileDropdownItems(t, 'sources', 'alice', makeUserMetrics(), '/posts', 'en'),
    ).toEqual([])
  })
})
