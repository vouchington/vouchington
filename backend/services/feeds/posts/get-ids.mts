import { attachShareNotes } from '@services/notifications/delivery-notes'
import { clampLimit } from '@services/pagination'
import type { PrivateUser } from '@services/users/types'
import type { PostFeedOptions, PostFeedResponse } from '../types.mts'
import { read, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getTimeRangeLowerBoundDate } from '../time-range-utils.mts'
import type { PostFeedWalkSort } from './get-ids/eligible-posts-cte.mts'
import type { PostFeedPageQueryOptions } from './get-ids/page-options.mts'
import { mapPostFeedResponse, parsePostFeedCursor } from './get-ids/feed-cursor.mts'
import { buildRankedPostFeedPageQueryBody } from './get-ids/ranked-walk-query.mts'
import { buildTopicPostFeedPageQueryBody } from './get-ids/topic-walk-query.mts'
import { getPostsWorkLimit } from '@services/posts/work-limits'
import { hasTopicMembershipFilters } from '@services/posts/search/query-builder/topic-filters'
import { buildPostFeedPageQueryBody } from './get-ids/page-query.mts'

const DEFAULT_MIN_SCORE_FOLLOW_USERS = -5
const DEFAULT_MIN_SCORE_FOLLOW_TOPICS = 0
const HOT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

export async function getPostFeedIds(
  currentUser: PrivateUser,
  options: PostFeedOptions = {},
  asOf: Date = new Date(),
  queryOptions: QueryOptions = {},
): Promise<PostFeedResponse> {
  const requestedInstant = new Date(asOf)
  if (!Number.isFinite(requestedInstant.getTime()))
    throw new RangeError('Invalid feed decision instant')
  const { feed_type = 'any', post_types, limit, time_range = '1w' } = options
  // Hot decays with age, so it ranks only a bounded recent window; longer windows rank by score.
  const sort: PostFeedWalkSort =
    options.sort === 'hot' ? (time_range === '1y' || time_range === 'all' ? 'best' : 'hot') : 'new'
  const cursor = parsePostFeedCursor(options.after, sort)
  if (options.has_unknown_hashtag)
    return {
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    }
  // The hot rank is immutable; keep one time-window decision instant across pages.
  const decisionInstant =
    cursor?.sort === 'hot' ? new Date(cursor.asOf ?? Number.NaN) : requestedInstant
  const requestedCutoff = getTimeRangeLowerBoundDate(time_range, decisionInstant)
  const hotFloor = new Date(decisionInstant.getTime() - HOT_WINDOW_MS)
  const cutoff =
    sort === 'hot' && (!requestedCutoff || requestedCutoff < hotFloor) ? hotFloor : requestedCutoff
  const safeLimit = clampLimit(limit)
  const inspectedRowCap = getPostsWorkLimit('feed_inspected_row_cap')

  const pageOptions: PostFeedPageQueryOptions = {
    communityId: options.community_id,
    currentUserId: currentUser.id,
    cursor,
    cutoff,
    eligibilityOptions: {
      currentUser,
      communityScope:
        feed_type === 'follow_communities'
          ? 'joined'
          : feed_type === 'any' && !options.community_id
            ? 'following'
            : 'none',
      postTypes: post_types,
      sort,
      textSearchQuery: options.text_search_query,
      universalTopicIds: options.universal_topic_ids,
      hashtagTopicIds: options.hashtag_topic_ids,
      hashtagAliasIds: options.hashtag_alias_ids,
      hasUnknownHashtag: options.has_unknown_hashtag,
    },
    feedType: feed_type,
    includeSharedPosts: feed_type === 'follow_users' || feed_type === 'any',
    minScoreFollowTopics: options.min_score_follow_topics ?? DEFAULT_MIN_SCORE_FOLLOW_TOPICS,
    minScoreFollowUsers: options.min_score_follow_users ?? DEFAULT_MIN_SCORE_FOLLOW_USERS,
    safeLimit,
  }
  // These filters can reject long runs of posts, so eligibility probes only a capped key walk.
  const isSelective = feed_type === 'follow_communities' || hasTopicMembershipFilters(options)
  const body =
    sort === 'hot' || (sort === 'best' && isSelective)
      ? buildRankedPostFeedPageQueryBody(pageOptions, inspectedRowCap)
      : isSelective
        ? buildTopicPostFeedPageQueryBody(pageOptions, inspectedRowCap)
        : buildPostFeedPageQueryBody(pageOptions)
  const query = sql`/* getPostFeedIds */
    `
  query.append(body)
  const { rows } = await read(query, queryOptions)
  const page = mapPostFeedResponse(rows, safeLimit, sort, decisionInstant)
  return { ...page, results: await attachShareNotes(currentUser.id, page.results, queryOptions) }
}
