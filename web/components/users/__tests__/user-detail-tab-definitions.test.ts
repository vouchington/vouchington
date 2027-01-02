// @vitest-environment node
import type { Translator } from '@ts-shared/ui-messages'
import { makeUserMetrics } from '@/test-helpers/components/user-profile-metrics'
import { describe, expect, it } from 'vitest'
import { buildUserProfileDropdownItems } from '../user-detail-tab-definitions'

const t: Translator = (key, params) => {
  const count = params?.count
  return (typeof count === 'number' || typeof count === 'string') && count ? `${key}:${count}` : key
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
