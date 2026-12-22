import { noActiveCommunityViewerBanSql } from '@services/communities/authorization'
import { read, type QueryExecutor, type QueryOptions } from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import sql from 'sql-template-strings'
import { isModerationStaff } from '@services/users'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'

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
    ...options
  }: {
    forVote?: boolean
    query?: QueryExecutor
    client?: QueryOptions['client']
    readOnly?: boolean
  } = {},
): Promise<Map<string, boolean>> {
  if (posts.length === 0) return new Map()

  const uniquePosts = [...new Map(posts.map(post => [post.id, post])).values()]
  const eligibility = buildDirectPostEligibilityFilter('candidate_post', 'access_post', {
    currentUserId: currentUser?.id ?? null,
    isModerationStaff: isModerationStaff(currentUser),
  })
  if (forVote && currentUser) {
    eligibility
      .append(sql` AND (access_post.community_id IS NULL OR EXISTS (
      SELECT 1 FROM communities c
      WHERE c.id = access_post.community_id AND c.deleted_at IS NULL
        AND (c.visibility = 'public' OR EXISTS (
          SELECT 1 FROM community_members cm
          WHERE cm.community_id = c.id AND cm.user_id = ${currentUser.id}
            AND cm.removed_at IS NULL AND `)
      .append(noActiveCommunityViewerBanSql(currentUser.id)).append(sql`
        ))
    ))`)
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
