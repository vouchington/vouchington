import { buildPageInfo } from '@modules/pagination'
import type { Community, CommunityMetrics } from '../types.mts'
import type {
  CommunityOwner,
  CommunitySortMode,
  SearchCommunitiesResult,
} from '../search-types.mts'

type CommunitySearchRow = Community & {
  tier?: number
  owner_id: string | null
  owner_username: string | null
  owner_account_type: CommunityOwner['account_type']
  member_count?: number
  post_count?: number
  list_item_count?: number
  proxy_follow_count?: number
  proxy_mute_count?: number
  virtual_subscription_count?: number
  trending_score?: number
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

export function mapCommunitySearchResult(
  rows: unknown[],
  options: {
    limit: number
    needsMetrics: boolean
    sort: CommunitySortMode
  },
): SearchCommunitiesResult {
  const hasNextPage = rows.length > options.limit
  const results: Community[] = []
  const usersMap: Record<string, CommunityOwner> = {}
  const metricsMap: Record<string, CommunityMetrics> = {}
  const tiers: Record<string, number> = {}
  const trendingScores: Record<string, number> = {}

  for (let i = 0; i < Math.min(rows.length, options.limit); i++) {
    const row = rows[i]! as CommunitySearchRow
    if (row.tier !== undefined) tiers[row.id] = row.tier
    results.push(toSearchCommunity(row))

    if (row.trending_score !== undefined) trendingScores[row.id] = row.trending_score

    if (row.owner_id && !usersMap[row.owner_id]) {
      usersMap[row.owner_id] = {
        id: row.owner_id,
        username: row.owner_username,
        account_type: row.owner_account_type,
      }
    }

    if (options.needsMetrics && row.member_count !== undefined) {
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
  }

  const pageInfo =
    options.sort === 'name'
      ? buildPageInfo(results, {
          hasNextPage,
          getCursor: c => ({ tier: tiers[c.id], name: c.name, id: c.id }),
        })
      : options.sort === 'trending'
        ? buildPageInfo(results, {
            hasNextPage,
            getCursor: c => ({ tier: tiers[c.id], score: trendingScores[c.id] ?? 0, id: c.id }),
          })
        : options.sort === 'members' || options.sort === 'discovery'
          ? buildPageInfo(results, {
              hasNextPage,
              getCursor: c => ({
                tier: tiers[c.id],
                score: metricsMap[c.id]?.member_count ?? 0,
                id: c.id,
              }),
            })
          : buildPageInfo(results, {
              hasNextPage,
              getCursor: c => ({
                tier: tiers[c.id],
                score: metricsMap[c.id]?.virtual_subscription_count ?? 0,
                id: c.id,
              }),
            })

  return { results, users: usersMap, page_info: pageInfo, community_metrics: metricsMap }
}
