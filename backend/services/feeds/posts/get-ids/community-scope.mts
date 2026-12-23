import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Which community posts a feed admits. `none` keeps to posts outside communities,
 * `series_follow_ups` adds later posts of an experience series, and `joined` lists only posts
 * in the viewer's communities (the `joined_communities` CTE).
 */
export type PostFeedCommunityScope = 'none' | 'series_follow_ups' | 'joined'

export function buildCommunityScopeFilter(scope: PostFeedCommunityScope): SQLStatement {
  if (scope === 'joined')
    return sql`posts.community_id IN (SELECT community_id FROM joined_communities)`
  return scope === 'series_follow_ups'
    ? sql`(posts.community_id IS NULL OR posts.id > posts.experience_series_id)`
    : sql`posts.community_id IS NULL`
}
