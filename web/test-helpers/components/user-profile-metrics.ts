import type { UserMetrics } from '@/types/user-metrics'
interface UserMetricsOverrides extends Omit<Partial<UserMetrics>, 'count' | 'count_capped'> {
  count?: Partial<UserMetrics['count']>
  count_capped?: Partial<UserMetrics['count_capped']>
}

export function makeUserMetrics(overrides: UserMetricsOverrides = {}): UserMetrics {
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
