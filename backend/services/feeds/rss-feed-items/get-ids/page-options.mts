import { clampLimit } from '@services/pagination'
import type { PrivateUser } from '@services/users/types'
import { getMinUuidv7ForDate } from '@modules/utils'
import createHttpError from 'http-errors'
import type { RssFeedItemFeedOptions } from '../../types.mts'
import { getRssFeedItemFeedCursorScope, parseRssFeedItemFeedCursor } from '../cursor.mts'
import { getCutoffDateForTimeRange } from '../query-utils.mts'
import type { FeedPageQueryOptions } from './build-page-query.mts'

/**
 * Resolves the viewer, cutoffs, cursor and page size of one personalized feed page, once, so the
 * page query and the story expansion's window read the same range.
 */
export function resolveRssFeedItemFeedPageOptions(
  currentUser: PrivateUser | null,
  options: RssFeedItemFeedOptions,
  asOf: Date = new Date(),
): {
  pageOptions: FeedPageQueryOptions
  cursorScope: ReturnType<typeof getRssFeedItemFeedCursorScope>
} {
  const decisionInstant = new Date(asOf)
  if (!Number.isFinite(decisionInstant.getTime()))
    throw new RangeError('Invalid feed decision instant')
  const { feed_type = 'any', limit, time_range = '1w' } = options
  const communityId = options.community_id
  const currentUserId = currentUser?.id
  const currentUserIsAdministrator = currentUser?.roles.includes('administrator') ?? false
  if (!currentUserId && !communityId) throw createHttpError(401, 'Authentication required')

  const minScoreFollowRssFeeds = options.min_score_follow_rss_feeds ?? -5
  const minScoreFollowTopics = options.min_score_follow_topics ?? 0
  const safeLimit = clampLimit(limit)
  const cursorScope = getRssFeedItemFeedCursorScope(currentUserId, {
    ...options,
    feed_type,
    time_range,
    min_score_follow_rss_feeds: minScoreFollowRssFeeds,
    min_score_follow_topics: minScoreFollowTopics,
    isAdministrator: currentUserIsAdministrator,
  })
  const { sort_at_lt, id_lt } = parseRssFeedItemFeedCursor(options.after, cursorScope)
  const requestedCutoff = getCutoffDateForTimeRange(time_range, decisionInstant).cutoffDate
  const sevenDayCutoff = new Date(decisionInstant.getTime() - 7 * 24 * 60 * 60 * 1000)
  const cutoffDate =
    requestedCutoff && requestedCutoff > sevenDayCutoff ? requestedCutoff : sevenDayCutoff
  return {
    cursorScope,
    pageOptions: {
      communityId,
      currentUserId,
      currentUserIsAdministrator,
      feedType: feed_type,
      filters: options,
      cutoffDate,
      itemCutoffId: getMinUuidv7ForDate(cutoffDate),
      cursorSortAt: sort_at_lt,
      cursorId: id_lt,
      safeLimit,
      minScoreFollowRssFeeds,
      minScoreFollowTopics,
      includeDirectItems: feed_type !== 'follow_users',
      includeSharedItems:
        !!currentUserId && !communityId && (feed_type === 'follow_users' || feed_type === 'any'),
    },
  }
}
