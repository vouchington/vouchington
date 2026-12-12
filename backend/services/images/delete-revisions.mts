import type { TransactionQuery } from '@data-stores/psql'
import { postFromView, type PostViewRow } from '@data-stores/psql/post-view-row'
import type { PostRevisionChanges } from '@services/post-revisions'
import { createPostModerationContent } from '@services/posts/content'
import sql from 'sql-template-strings'

type DeletionPost = PostViewRow & {
  attachments: Array<{ image_id: string; order_index: number; caption: string; active: boolean }>
}

/** One deletion page. History includes retired attachments, moderation only live placements. */
export async function writeImageDeletionPostRevisions(
  transaction: TransactionQuery,
  postIds: readonly string[],
  deletedImageId: string,
): Promise<string[]> {
  const { rows } = await transaction<DeletionPost>(sql`/* processImageDeletionPage:inputs */
    WITH page_images AS (
      SELECT attachment.post_id, json_agg(json_build_object('image_id', attachment.image_id, 'order_index', attachment.order_index,
        'caption', attachment.caption, 'active', placement.id IS NOT NULL)
        ORDER BY attachment.order_index) AS attachments
      FROM post_images attachment
      LEFT JOIN image_placements binding
        ON binding.post_id = attachment.post_id AND binding.image_id = attachment.image_id
      LEFT JOIN media_placements placement
        ON placement.id = binding.placement_id AND placement.retired_at IS NULL
      WHERE attachment.post_id = ANY(${postIds}::uuid[])
      GROUP BY attachment.post_id
    )
    SELECT post.*, COALESCE(page_images.attachments, '[]'::json) AS attachments
    FROM view_posts post
    LEFT JOIN page_images ON page_images.post_id = post.id
    WHERE post.id = ANY(${postIds}::uuid[])`)
  if (!rows.length) return []
  const ids = rows.map(row => row.id)
  const hashes = rows.map(
    row =>
      createPostModerationContent({
        ...postFromView(row),
        images: row.attachments.filter(image => image.active),
      }).content_sha256,
  )
  const changes = rows.map(row => {
    const before = row.attachments.map(image => image.image_id)
    return JSON.stringify({
      post_images: { before, after: before.filter(id => id !== deletedImageId) },
    } satisfies PostRevisionChanges)
  })
  await transaction(sql`/* processImageDeletionPage:rehash */
    UPDATE posts SET llm_moderation_content_sha256 = input.hash
    FROM unnest(${ids}::uuid[], ${hashes}::bytea[]) AS input(id, hash)
    WHERE posts.id = input.id`)
  await transaction(sql`/* processImageDeletionPage:revisions */
    INSERT INTO post_revisions (post_id, revision_type, revised_by_id, changes)
    SELECT id, 'update', NULL, changes FROM unnest(${ids}::uuid[], ${changes}::jsonb[]) AS input(id, changes)`)
  return ids
}
