import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { DELETED_USER_ID } from '@voucha/types/entities/user-constants'

/** Returns true when this post is the user's first non-deleted post in the community. */
export async function isFirstCommunityPost(
  communityId: string,
  userId: string,
  postId: string,
): Promise<boolean> {
  if (userId === DELETED_USER_ID) return false
  // Runs for a post just created: a replica without it would answer false and skip detection.
  const { rows } = await write<{ is_first: boolean }>(sql`/* isFirstCommunityPost */
    SELECT (
      SELECT id
      FROM posts
      WHERE created_by_id = ${userId}
        AND community_id = ${communityId}
        AND id <= ${postId}
        AND deleted_at IS NULL
      ORDER BY id ASC
      LIMIT 1
    ) = ${postId} AS is_first
  `)
  return rows[0]?.is_first ?? false
}
