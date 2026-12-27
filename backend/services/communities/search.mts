import { appendMatchedPageCounts } from './search/text-filter.mts'
import { read, withPrimaryReads } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { CommunityListType } from './types.mts'
import type { PrivateUser } from '@services/users/types'
import { isAdminUser } from '@services/users/authorization'
import { appendFeedCategoryFilter } from './search/feed-category-filter.mts'
import { appendTopicIdsFilter } from './search/topic-ids-filter.mts'
import { mapCommunitySearchResult } from './search/result-mapper.mts'
import { appendEligiblePostTypeFilter } from './search/eligible-post-type-filter.mts'
import { parseCommunitySearchCursor } from './search/cursor.mts'
import { communityCandidateSortTail, communitySelectedSortOrder } from './search/sort-tail.mts'
import { buildCommunityImagePlacementSelect } from './search/image-placements.mts'
import {
  appendNewCommunityCandidates,
  startCommunityCandidates,
} from './search/candidate-query.mts'
import { communityViewerVisibilitySql } from './authorization.mts'
import { communityColumns } from './columns.mts'
import type { CommunityRootPostType } from './post-type-settings.mts'
import type {
  CommunitySortMode,
  CommunityFeedCategory,
  SearchCommunitiesResult,
} from './search-types.mts'
export { COMMUNITY_SORT_MODES } from './search-types.mts'
export type {
  CommunitySortMode,
  CommunityFeedCategory,
  SearchCommunitiesResult,
} from './search-types.mts'

// Only snapshot-ranked browse pages need a union with newly created communities.
const communitySnapshotRank = {
  name: null,
  trending: null,
  members: 'member_count',
  discovery: 'discovery_score',
  virtual_subscriptions: 'virtual_subscription_count',
} as const

export async function searchCommunities(
  options?: QueryOptions & {
    currentUser?: PrivateUser | null
    search?: string
    limit?: number
    after?: string
    memberUserId?: string
    sort?: CommunitySortMode
    listType?: CommunityListType
    listScope?: 'mine'
    /** Leaves out the private communities that the viewer could otherwise see. */
    publicOnly?: boolean
    feedCategory?: CommunityFeedCategory
    hasListType?: boolean
    hasListItems?: boolean
    topicIds?: string[]
    hashtagHasNoMatches?: boolean
    eligiblePostType?: CommunityRootPostType
  },
): Promise<SearchCommunitiesResult> {
  const limit = options?.limit ?? 20
  assert(Number.isInteger(limit), 422, 'limit must be an integer')
  assert(limit > 0 && limit <= 100, 422, 'limit must be between 1 and 100')

  const sort = options?.sort ?? 'name'

  const search = options?.search?.trim()
  const cursor = parseCommunitySearchCursor(options?.after, sort, !!search)
  const listedVirtual = !!options?.hasListItems && sort === 'virtual_subscriptions'
  const rankColumn = communitySnapshotRank[sort]
  const candidates = startCommunityCandidates(
    sort,
    !!options?.hasListItems,
    limit,
    search,
    options?.memberUserId,
  )

  const eligibility = sql``
  appendEligiblePostTypeFilter(eligibility, options?.currentUser, options?.eligiblePostType)
  if (options?.hashtagHasNoMatches) eligibility.append(sql` AND FALSE`)

  if (options?.listScope === 'mine') {
    assert(options.currentUser, 401, 'Unauthorized')
    eligibility.append(sql`
      AND (
        EXISTS (
          SELECT 1 FROM community_members cm
          WHERE cm.community_id = c.id
            AND cm.user_id = ${options.currentUser.id}
            AND cm.removed_at IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM relation__user__proxy_follow__community rpf
          WHERE rpf.object_id = c.id
            AND rpf.subject_id = ${options.currentUser.id}
            AND rpf.deleted_at IS NULL
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__proxy_mute__community rpm
        WHERE rpm.object_id = c.id
          AND rpm.subject_id = ${options.currentUser.id}
          AND rpm.deleted_at IS NULL
      )`)
  }

  const visibilityViewer = options?.publicOnly ? null : options?.currentUser
  const visibility = sql` AND `.append(communityViewerVisibilitySql(visibilityViewer))
  const isOwnMemberFilter =
    !!options?.memberUserId && options.memberUserId === options?.currentUser?.id
  eligibility.append(
    isOwnMemberFilter
      ? sql` AND `.append(communityViewerVisibilitySql(visibilityViewer, true))
      : visibility,
  )

  if (options?.listType) {
    eligibility.append(sql` AND c.list_type = ${options.listType}`)
  }

  if (options?.hasListType) {
    eligibility.append(sql` AND c.list_type IS NOT NULL`)
  }

  if (options?.hasListItems) {
    // Recheck live items so a stale listed rank cannot keep an emptied list eligible.
    eligibility.append(sql` AND (
      SELECT true FROM view_community_list_items items WHERE items.community_id = c.id LIMIT 1
    ) IS TRUE`)
  }

  appendFeedCategoryFilter(eligibility, options?.feedCategory)
  appendTopicIdsFilter(eligibility, options?.topicIds)
  candidates.append(eligibility)
  if (listedVirtual) candidates.append(sql` AND counts.list_item_count > 0`)
  candidates.append(
    communityCandidateSortTail(sort, cursor, limit, listedVirtual && !search, visibility, !!search),
  )

  if (search && (sort === 'name' || sort === 'trending'))
    appendMatchedPageCounts(candidates, sort === 'trending')
  if (!search && !listedVirtual && rankColumn) {
    appendNewCommunityCandidates(candidates, {
      rankColumn,
      eligibility,
      limit,
      cursor,
      memberUserId: options?.memberUserId,
    })
  }

  if (listedVirtual && !search) candidates.append(sql` ) picked`)
  candidates.append(sql`
    )
    SELECT `)
  if (search) candidates.append('selected.tier, ')
  candidates.append(communityColumns('c'))
  candidates.append(
    ', u.id AS owner_id, u.username AS owner_username, (SELECT e.account_type FROM view_embedded_users e WHERE e.id = u.id) AS owner_account_type',
  )
  candidates.append(buildCommunityImagePlacementSelect())
  if (sort === 'trending') candidates.append(sql`, selected.trending_score`)
  candidates.append(sql`,
      COALESCE(selected.member_count, 0) AS member_count,
      vm.post_count,
      COALESCE(selected.list_item_count, 0) AS list_item_count,
      COALESCE(selected.proxy_follow_count, 0) AS proxy_follow_count,
      COALESCE(selected.proxy_mute_count, 0) AS proxy_mute_count,
      COALESCE(selected.virtual_subscription_count, 0) AS virtual_subscription_count`)
  // A generic plan can hash every community for a parameterized page size.
  // Keep hydration to one primary-key lookup for each selected row.
  candidates.append(sql`
    FROM candidate_communities selected
    JOIN LATERAL (SELECT `)
  candidates.append(communityColumns('hydrated'))
  candidates.append(
    sql` FROM communities hydrated WHERE hydrated.id = selected.id LIMIT 1) c ON TRUE`,
  )
  candidates.append(sql` LEFT JOIN users u ON u.id = c.created_by_id`)
  candidates.append(sql` JOIN LATERAL (
    WITH keyed_metrics AS MATERIALIZED (
      SELECT post_count FROM view_community_metrics WHERE id = selected.id)
    SELECT post_count FROM keyed_metrics
  ) vm ON TRUE`)
  candidates.append(communitySelectedSortOrder(sort, !!search))
  const searchQuery = sql`/* searchCommunities */`.append(candidates)
  // Private discovery depends on the current ban state before reconciliation.
  const readPage = () => read(searchQuery, options)
  const viewer = options?.currentUser
  const { rows } = await (viewer && !isAdminUser(viewer) ? withPrimaryReads(readPage) : readPage())
  return mapCommunitySearchResult(rows, { limit, needsMetrics: true, sort })
}
