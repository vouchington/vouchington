import { appendMatchedPageCounts } from './search/text-filter.mts'
import { read, withPrimaryReads, withCustomPlan } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { CommunityListType } from './types.mts'
import type { PrivateUser } from '@services/users/types'
import { isAdminUser } from '@services/users/authorization'
import { appendFeedCategoryFilter } from './search/feed-category-filter.mts'
import { appendTopicIdsFilter } from './search/topic-ids-filter.mts'
import {
  communitySearchPage,
  mapCommunitySearchResult,
  type CommunitySearchRef,
  type CommunitySearchRow,
} from './search/result-mapper.mts'
import { appendEligiblePostTypeFilter } from './search/eligible-post-type-filter.mts'
import { parseCommunitySearchCursor } from './search/cursor.mts'
import { communityCandidateSortTail } from './search/sort-tail.mts'
import { selectCommunityPage } from './search/page-projection.mts'
import {
  appendNewCommunityCandidates,
  startCommunityCandidates,
} from './search/candidate-query.mts'
import { communityViewerVisibilitySql } from './authorization.mts'
import type { CommunityRootPostType } from './post-type-settings.mts'
import type {
  CommunitySortMode,
  CommunityFeedCategory,
  SearchCommunitiesResult,
} from './search-types.mts'
export { COMMUNITY_SORT_MODES } from './search-types.mts'
export type { CommunitySortMode, SearchCommunitiesResult } from './search-types.mts'

// Only snapshot-ranked browse pages need a union with newly created communities.
const communitySnapshotRank = {
  name: null,
  trending: null,
  members: 'member_count',
  discovery: 'discovery_score',
  virtual_subscriptions: 'virtual_subscription_count',
} as const

type CommunitySearchOptions = QueryOptions & {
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
}

function buildCommunitySearch(options: CommunitySearchOptions, projection: 'full' | 'references') {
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
  candidates
    .append(sql`)`)
    .append(selectCommunityPage(projection, sort, !!search, options.currentUser?.id))
  const searchQuery = sql`/* searchCommunities */`.append(candidates)
  return { searchQuery, sort, limit }
}

export type AnonymousCommunitySearchOptions = Omit<CommunitySearchOptions, 'currentUser'> & {
  currentUser?: null | undefined
}

export async function searchCommunityIds(options: AnonymousCommunitySearchOptions) {
  const { searchQuery, sort, limit } = buildCommunitySearch(options, 'references')
  const { rows } = await read<CommunitySearchRef>(searchQuery, withCustomPlan(options))
  const { results, page_info, community_metrics } = communitySearchPage(rows, limit, sort)
  return { ids: results.map(row => row.id), page_info, community_metrics }
}

export async function searchCommunities(
  options: CommunitySearchOptions = {},
): Promise<SearchCommunitiesResult> {
  const { searchQuery, sort, limit } = buildCommunitySearch(options, 'full')
  // Private discovery depends on the current ban state before reconciliation.
  // The generic plan of this optional-filter search executes worse than a custom one.
  const readPage = () => read<CommunitySearchRow>(searchQuery, withCustomPlan(options))
  const viewer = options?.currentUser
  const { rows } = await (viewer && !isAdminUser(viewer) ? withPrimaryReads(readPage) : readPage())
  return mapCommunitySearchResult(rows, limit, sort)
}
