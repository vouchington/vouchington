import sql, { type SQLStatement } from 'sql-template-strings'
import {
  buildClearanceClause,
  buildCommunityPublicationStateClause,
} from '@modules/feed-query-builders/post-publication-eligibility-clauses'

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

/**
 * Following keeps staff access for posts outside communities. For community posts this adds back
 * the community's approval and platform clearance, so an administrator sees what a member sees.
 */
export function buildStaffCommunityApprovalFilter(currentUserId: string): SQLStatement {
  return sql`(root_post.community_id IS NULL OR (`
    .append(buildCommunityPublicationStateClause('root_post', true))
    .append(sql` AND `)
    .append(buildClearanceClause('posts', currentUserId))
    .append(sql` AND `)
    .append(buildClearanceClause('root_post', currentUserId))
    .append(sql`))`)
}
