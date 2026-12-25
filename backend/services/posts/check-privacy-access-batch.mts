import { postCommunityContributionSql } from '@modules/feed-query-builders/community-contribution'
import { read, type QueryExecutor, type QueryOptions } from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import sql from 'sql-template-strings'
import { isModerationStaff } from '@services/users'
import {
  buildDirectPostEligibilityFilter,
  buildModeratorReadPostEligibilityFilter,
  buildOwnPostEligibilityFilter,
} from '@modules/feed-query-builders'

export type PostAccessInput = { id: string }

/**
 * Checks whether the current user can view a batch of posts.
 */
export async function canViewPostsBatch(
  currentUser: PrivateUser | null,
  posts: PostAccessInput[],
  {
    query,
    forVote,
    includeOwnUnapprovedCommunityPost,
    includeModeratedRemovedPost,
    ...options
  }: {
    forVote?: boolean
    includeOwnUnapprovedCommunityPost?: boolean
    /** Only for reading one post: also what the viewer's community rejected or removed. */
    includeModeratedRemovedPost?: boolean
    query?: QueryExecutor
    client?: QueryOptions['client']
    readOnly?: boolean
  } = {},
): Promise<Map<string, boolean>> {
  if (posts.length === 0) return new Map()

  const uniquePosts = [...new Map(posts.map(post => [post.id, post])).values()]
  const viewer = {
    currentUserId: currentUser?.id ?? null,
    isModerationStaff: isModerationStaff(currentUser),
  }
  const eligibility =
    includeModeratedRemovedPost && currentUser
      ? buildModeratorReadPostEligibilityFilter('candidate_post', 'access_post', {
          ...viewer,
          currentUserId: currentUser.id,
          includeOwnUnapproved: includeOwnUnapprovedCommunityPost === true,
        })
      : includeOwnUnapprovedCommunityPost
        ? buildOwnPostEligibilityFilter('candidate_post', 'access_post', viewer)
        : buildDirectPostEligibilityFilter('candidate_post', 'access_post', viewer)
  if (forVote && currentUser) {
    eligibility.append(sql` AND `).append(postCommunityContributionSql(currentUser.id))
  }
  const filter = sql`input(post_id) AS (
      SELECT UNNEST(${uniquePosts.map(post => post.id)}::uuid[])
    )
    SELECT candidate_post.id AS post_id
    FROM input
    JOIN posts candidate_post ON candidate_post.id = input.post_id
    JOIN posts access_post ON access_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
    WHERE `.append(eligibility)
  const statement = `/* canViewPostsBatch */
    WITH ${filter.text}`
  const { rows } = query
    ? await query<{ post_id: string }>(statement, filter.values)
    : await read<{ post_id: string }>(statement, filter.values, options)
  const visible = new Set(rows.map(row => row.post_id))
  return new Map(posts.map(post => [post.id, visible.has(post.id)]))
}
