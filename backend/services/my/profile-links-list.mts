import { read, type QueryExecutor } from '@data-stores/psql'
import type { ImagePlacementTuple } from '@services/media-delivery-safety'
import sql from 'sql-template-strings'
import type { ProfileLink } from './profile-links-types.mts'

/**
 * The one rule for showing a link's image: its surface placement is not retired and is publicly
 * projected. Follows `JOIN` or `LEFT JOIN` on `user_profile_links pl`.
 */
const deliverableImage = sql`(
    image_surface_placements surface
    JOIN media_placements placement
      ON placement.id = surface.placement_id AND placement.retired_at IS NULL
    JOIN view_publicly_projected_image_placements public_delivery
      ON public_delivery.placement_id = placement.id
      AND public_delivery.placement_revision = placement.revision
      AND public_delivery.image_id = surface.image_id
  )
  ON surface.user_profile_link_id = pl.id
  AND surface.image_id = pl.image_id
  AND surface.surface_kind = 'user-profile-link-image'
`
const imagePlacement = sql`jsonb_build_object(
    'placement_id', placement.id, 'placement_revision', placement.revision, 'image_id', surface.image_id
  )`

export async function listProfileLinks(userId: string): Promise<ProfileLink[]> {
  return listProfileLinksByUserIds([userId])
}

/** Each user's links in display order. */
export async function listProfileLinksByUserIds(
  userIds: string[],
  query: QueryExecutor = read,
): Promise<ProfileLink[]> {
  const statement = sql`/* listProfileLinks */
    SELECT pl.id, pl.user_id, pl.link_type, pl.sort_order, pl.url_id, u.url, pl.handle, pl.name, pl.image_id, pl.created_at, pl.updated_at,
      CASE WHEN public_delivery.placement_id IS NULL THEN NULL ELSE `
    .append(imagePlacement)
    .append(sql` END AS image_placement
    FROM user_profile_links pl
    LEFT JOIN urls u ON u.id = pl.url_id
    LEFT JOIN `)
    .append(deliverableImage).append(sql`
    WHERE pl.user_id = ANY(${userIds}::uuid[])
    ORDER BY pl.user_id ASC, pl.sort_order ASC, pl.id ASC`)
  const { rows } = await query<ProfileLink>(statement)
  return rows
}

/** The publicly deliverable image placement of each given link; links without one are absent. */
export async function listProfileLinkImagePlacements(
  linkIds: string[],
): Promise<Map<string, ImagePlacementTuple>> {
  if (linkIds.length === 0) return new Map()
  const statement = sql`/* listProfileLinkImagePlacements */
    SELECT pl.id AS link_id, `
    .append(imagePlacement)
    .append(sql` AS image_placement
    FROM user_profile_links pl
    JOIN `)
    .append(deliverableImage).append(sql`
    WHERE pl.id = ANY(${linkIds}::uuid[])`)
  const { rows } = await read<{ link_id: string; image_placement: ImagePlacementTuple }>(statement)
  return new Map(rows.map(row => [row.link_id, row.image_placement]))
}
