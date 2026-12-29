import { read } from '@data-stores/psql'
import { getMediaDeliveryEdgeEnforcementMode } from '@modules/aws/media-delivery-registry'
import sql from 'sql-template-strings'
import type { PostImagePlacement } from './image-placements.mts'

export function readablePostImages(postId: string) {
  return sql`
    SELECT pi.image_id, pi.order_index, pi.caption,
      placement.id AS placement_id, placement.revision AS placement_revision
    FROM post_images pi
    JOIN image_placements image_placement
      ON image_placement.post_id = pi.post_id AND image_placement.image_id = pi.image_id
    JOIN media_placements placement
      ON placement.id = image_placement.placement_id
      AND placement.retired_at IS NULL
      AND placement.copyright_withheld_at IS NULL
    JOIN images ON images.id = pi.image_id
      AND images.deleted_at IS NULL
      AND images.upload_completed_at IS NOT NULL
      AND images.quarantine_pending_at IS NULL
      AND images.is_flagged_by_openai_omni_moderation = FALSE
      AND images.openai_omni_moderation_results IS NOT NULL
      AND images.openai_omni_moderation_created_at IS NOT NULL
    WHERE pi.post_id = ${postId}
  `
}

export async function getPostImages(postId: string): Promise<PostImagePlacement[]> {
  const statement = sql`/* getPostImages */`
  statement.append(readablePostImages(postId))
  statement.append(sql`
      AND (
        ${getMediaDeliveryEdgeEnforcementMode() === 'enforce'} = false
        OR EXISTS (
          SELECT 1
          FROM view_publicly_projected_image_placements delivery
          WHERE delivery.placement_id = placement.id
            AND delivery.placement_revision = placement.revision
            AND delivery.image_id = pi.image_id
        )
      )
    ORDER BY pi.order_index
  `)
  const { rows } = await read<PostImagePlacement>(statement)
  return rows
}
