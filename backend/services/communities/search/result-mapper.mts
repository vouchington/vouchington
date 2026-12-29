import { buildPageInfo } from '@modules/pagination'
import type { Community, CommunityMetrics } from '../types.mts'
import type {
  CommunityOwner,
  CommunitySortMode,
  SearchCommunitiesResult,
} from '../search-types.mts'

export type CommunitySearchRef = {
  id: string
  name?: string
  tier?: number
  member_count: number
  post_count: number
  list_item_count: number
  proxy_follow_count: number
  proxy_mute_count: number
  virtual_subscription_count: number
  trending_score?: number
}

export type CommunitySearchRow = CommunitySearchRef &
  Community & {
    has_active_ban?: boolean
    owner_id: string | null
    owner_username: string | null
    owner_account_type: CommunityOwner['account_type']
  }

/** The public fields of one community search result. */
export function toSearchCommunity(community: Community): Community {
  return {
    __entity_type: 'community',
    id: community.id,
    name: community.name,
    slug: community.slug,
    markdown: community.markdown,
    visibility: community.visibility,
    member_roster_visibility: community.member_roster_visibility,
    list_type: community.list_type,
    member_invites_allowed_at: community.member_invites_allowed_at,
    post_approval_required_at: community.post_approval_required_at,
    should_allow_review_posts: community.should_allow_review_posts,
    should_allow_experience_posts: community.should_allow_experience_posts,
    trusted_at: community.trusted_at,
    profile_image_id: community.profile_image_id,
    banner_image_id: community.banner_image_id,
    profile_image_placement: community.profile_image_placement,
    banner_image_placement: community.banner_image_placement,
    created_by_id: community.created_by_id,
    created_at: community.created_at,
    updated_at: community.updated_at,
    deleted_at: community.deleted_at,
    deleted_by_id: community.deleted_by_id,
    archived_at: community.archived_at,
    archived_by_id: community.archived_by_id,
    default_language: community.default_language ?? null,
    lingua_rs_detected_language: community.lingua_rs_detected_language ?? null,
    rules_markdown: community.rules_markdown,
  }
}

export function communitySearchPage<T extends CommunitySearchRef>(
  rows: T[],
  limit: number,
  sort: CommunitySortMode,
) {
  const results = rows.slice(0, limit)
  const metricsMap: Record<string, CommunityMetrics> = {}
  for (const row of results) {
    metricsMap[row.id] = {
      __entity_type: 'community_metrics',
      id: row.id,
      member_count: row.member_count,
      post_count: row.post_count ?? 0,
      list_item_count: row.list_item_count ?? 0,
      proxy_follow_count: row.proxy_follow_count ?? 0,
      proxy_mute_count: row.proxy_mute_count ?? 0,
      virtual_subscription_count: row.virtual_subscription_count ?? 0,
    }
  }
  const page_info = buildPageInfo(results, {
    hasNextPage: rows.length > limit,
    getCursor: row => {
      const { tier, id } = row
      if (sort === 'name') return { tier, name: row.name!, id }
      if (sort === 'trending') return { tier, score: row.trending_score ?? 0, id }
      const score =
        sort === 'virtual_subscriptions' ? row.virtual_subscription_count : row.member_count
      return { tier, score, id }
    },
  })
  return { results, page_info, community_metrics: metricsMap }
}

export function mapCommunitySearchResult(
  rows: CommunitySearchRow[],
  limit: number,
  sort: CommunitySortMode,
): SearchCommunitiesResult {
  const { results, page_info, community_metrics } = communitySearchPage(rows, limit, sort)
  const activeBans: string[] = []
  const users: Record<string, CommunityOwner> = {}
  for (const row of results) {
    if (row.has_active_ban) activeBans.push(row.id)
    if (row.owner_id && !users[row.owner_id]) {
      users[row.owner_id] = {
        id: row.owner_id,
        username: row.owner_username,
        account_type: row.owner_account_type,
      }
    }
  }
  return {
    results: results.map(toSearchCommunity),
    users,
    page_info,
    community_metrics,
    ...(activeBans.length ? { active_ban_community_ids: activeBans } : {}),
  }
}
