import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Which community posts a feed admits. `none` keeps to posts outside communities, `joined` lists
 * only posts in the viewer's communities (the `joined_communities` CTE), and `following` mixes
 * those with posts outside communities and later posts of an experience series.
 */
export type PostFeedCommunityScope = 'none' | 'following' | 'joined'

export function buildCommunityScopeFilter(scope: PostFeedCommunityScope): SQLStatement {
  if (scope === 'none') return sql`posts.community_id IS NULL`
  const joined = sql`posts.community_id IN (SELECT community_id FROM joined_communities)`
  if (scope === 'joined') return joined
  return sql`(posts.community_id IS NULL OR posts.id > posts.experience_series_id OR `
    .append(joined)
    .append(sql`)`)
}
