import { read, type QueryOptions } from '@data-stores/psql'
import { postFromView, type PostViewRow } from '@data-stores/psql/post-view-row'
import sql from 'sql-template-strings'
import type { Post } from './types.mts'

type ActiveImage = NonNullable<Post['images']>[number]
type Attachment =
  | (ActiveImage & { active: true })
  | (Omit<ActiveImage, 'placement_id' | 'placement_revision'> & {
      active: false
      placement_id: null
      placement_revision: null
    })

/** Keep every attachment for history, but only active placements for moderation. */
export async function getPostModerationInputs(
  postIds: readonly string[],
  options: Pick<QueryOptions, 'query' | 'readOnly'>,
) {
  const { rows } = await read<PostViewRow & { attachments: Attachment[] }>(
    sql`/* getPostModerationInputs */
    WITH page_images AS (
      SELECT attachment.post_id, json_agg(json_build_object('image_id', attachment.image_id, 'order_index', attachment.order_index,
        'caption', attachment.caption, 'placement_id', placement.id,
        'placement_revision', placement.revision, 'active', placement.id IS NOT NULL)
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
    WHERE post.id = ANY(${postIds}::uuid[])`,
    options,
  )
  return rows.map(({ attachments, ...row }) => {
    const images: ActiveImage[] = []
    for (const attachment of attachments) {
      if (!attachment.active) continue
      const { active, ...image } = attachment
      images.push(image)
    }
    return { post: Object.assign(postFromView(row), { images }), attachments }
  })
}

export async function getPostModerationInput(
  postId: string,
  options: Pick<QueryOptions, 'query' | 'readOnly'> = {},
): Promise<Post | null> {
  const [input] = await getPostModerationInputs([postId], options)
  return input?.post ?? null
}
