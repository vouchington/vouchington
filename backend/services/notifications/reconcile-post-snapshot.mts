import { write, type QueryOptions } from '@data-stores/psql'
import {
  buildNotificationPostEligibilityFilter,
  buildPublicPostEligibilityFilter,
} from '@modules/feed-query-builders'
import sql from 'sql-template-strings'

export type PostNotificationSnapshot = {
  id: string
  post_type: string
  title: string
  markdown: string
  slug: string | null
  created_at: Date
  created_by_id: string | null
  username: string | null
  is_anonymous: boolean
  broadcast: string
  privacy: string
  clearance_status: string | null
  is_content_eligible: boolean
  is_manual_send_content_eligible: boolean
  parent_post_id: string | null
  root_post_id: string | null
  root_created_by_id: string | null
  root_broadcast: string
  root_privacy: string
  root_slug: string | null
  root_post_type: string | null
}

export async function getPostNotificationSnapshot(
  postId: string,
  options: QueryOptions = {},
): Promise<PostNotificationSnapshot | null> {
  const query = sql`/* getPostNotificationSnapshot */
    SELECT
      posts.id,
      posts.post_type,
      posts.title,
      posts.markdown,
      post_slugs.slug,
      posts.created_at,
      posts.created_by_id,
      users.username,
      posts.is_anonymous,
      posts.broadcast,
      posts.privacy,
      CASE WHEN posts.approved_at IS NOT NULL THEN 'approve'
        WHEN posts.rejected_at IS NOT NULL THEN 'reject'
        WHEN posts.in_review_at IS NOT NULL THEN 'mark_in_review'
        ELSE NULL END AS clearance_status,
      `
  query
    .append(buildNotificationPostEligibilityFilter('posts', 'root_posts'))
    .append(sql` AS is_content_eligible,
      `)
    .append(
      buildPublicPostEligibilityFilter('posts', 'root_posts', {
        includeRegisteredAudience: true,
      }),
    ).append(sql` AND posts.post_type <> 'comment'
      AS is_manual_send_content_eligible,
      posts.parent_post_id,
      posts.root_post_id,
      root_posts.created_by_id AS root_created_by_id,
      root_posts.broadcast AS root_broadcast,
      root_posts.privacy AS root_privacy,
      root_slugs.slug AS root_slug,
      root_posts.post_type AS root_post_type
    FROM posts
    LEFT JOIN post_slugs ON post_slugs.post_id = posts.id
    LEFT JOIN users ON users.id = posts.created_by_id
    LEFT JOIN posts root_posts ON root_posts.id = COALESCE(posts.root_post_id, posts.id)
    LEFT JOIN post_slugs root_slugs ON root_slugs.post_id = root_posts.id
    WHERE posts.id = ${postId}
    LIMIT 1
  `)

  const { rows } = await write(query, options)
  return (rows[0] as PostNotificationSnapshot | undefined) ?? null
}
