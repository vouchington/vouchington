import sql, { type SQLStatement } from 'sql-template-strings'
import type { PostFeedOptions } from '../../types.mts'
import { buildDirectTopicsFilter } from './topic-match-filter.mts'

/** Matches the floor for followed people: a joined community is a source the viewer chose. */
const MIN_SCORE_JOINED_COMMUNITY = -5

/**
 * The feed-type condition for a direct delivery, written as plain predicates over the
 * `eligible_posts` row so the planner can evaluate it inside the page walk.
 */
export function buildDirectMatchCondition({
  feedType,
  minScoreFollowTopics,
  minScoreFollowUsers,
  currentUserId,
  communityId,
}: {
  feedType: PostFeedOptions['feed_type']
  minScoreFollowTopics: number
  minScoreFollowUsers: number
  currentUserId: string
  communityId?: string
}): SQLStatement {
  const joinedCommunityScore = sql`eligible_posts.votes_score_net >= ${MIN_SCORE_JOINED_COMMUNITY}`
  // `eligible_posts` already holds only posts in the viewer's communities for this feed type.
  if (feedType === 'follow_communities') return joinedCommunityScore
  // Matching an anonymous post on its author would tell the viewer who wrote it.
  const source = sql`(
    NOT eligible_posts.is_anonymous
    AND eligible_posts.votes_score_net >= ${minScoreFollowUsers}
    AND EXISTS (
      SELECT 1 FROM followed_users
      WHERE followed_users.user_id = eligible_posts.created_by_id
    )
  )`
  const topics = sql`(
    eligible_posts.votes_score_net >= ${minScoreFollowTopics}
    AND (`.append(buildDirectTopicsFilter()).append(sql`)
  )`)
  if (feedType === 'follow_users') return source
  if (feedType === 'follow_topics') return topics
  const followsSourceOrTopic = sql`(`
    .append(source)
    .append(feedType === 'all' ? sql` AND ` : sql` OR `)
    .append(topics)
    .append(sql`)`)
  if (feedType === 'any' && !communityId) {
    return sql`((eligible_posts.community_id IS NULL AND `
      .append(followsSourceOrTopic)
      .append(sql`) OR (`)
      .append(joinedCommunityScore).append(sql`
      AND eligible_posts.community_id IN (SELECT community_id FROM joined_communities)
    ) OR (
      eligible_posts.id > eligible_posts.experience_series_id
      AND EXISTS (
        SELECT 1 FROM relation__user__follow__experience_series AS series_follow
        WHERE series_follow.subject_id = ${currentUserId}
          AND series_follow.object_id = eligible_posts.experience_series_id
          AND series_follow.deleted_at IS NULL
      )
    ))`)
  }
  return followsSourceOrTopic
}
