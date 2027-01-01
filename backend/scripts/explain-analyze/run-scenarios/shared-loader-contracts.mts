import { imageIdRead } from '../plan-index-reads.mts'
import type { ScenarioPlanContract } from '../plan-expectations.mts'
// Maximum processed rows across both forced plan modes and both captures, plus 20% rounded up.
const rowBudgets = {
  'topic-redirect-batch': {
    topics: 15,
    topic_aliases: 2,
    url_hostnames: 0,
    image_surface_placements: 0,
    media_delivery_registry_records: 0,
    media_placements: 0,
    media_delivery_registry_changes: 0,
    images: 0,
    users: 0,
    facebook_accounts: 0,
    apple_accounts: 0,
    google_accounts: 0,
    x_accounts: 0,
    linkedin_accounts: 0,
    microsoft_accounts: 0,
    github_accounts: 0,
    agents: 0,
    user_roles: 0,
    user_role_types: 0,
  },
  'delegated-post-access-batch': {
    posts: 24,
    stories: 0,
    rss_feed_items: 0,
    rss_feed_item_sources: 0,
    rss_feeds: 0,
    story_posts: 0,
    relation__user__follow__user: 0,
    communities: 3,
    community_members: 0,
    community_post_reviews: 3,
  },
} as const

export function sharedLoaderContract(scenario: keyof typeof rowBudgets): ScenarioPlanContract {
  return {
    expectations: [
      ...('images' in rowBudgets[scenario] ? [imageIdRead] : []),
      ...Object.entries(rowBudgets[scenario]).map(([relation, max]) => ({
        kind: 'maxProcessedRows' as const,
        relation,
        max,
      })),
    ],
  }
}
