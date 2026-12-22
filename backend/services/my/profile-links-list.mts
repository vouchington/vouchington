import { read, type QueryExecutor } from '@data-stores/psql'
import type { ImagePlacementTuple } from '@services/media-delivery-safety'
import sql from 'sql-template-strings'
import type { ProfileLink } from './profile-links-types.mts'

export async function listProfileLinks(userId: string): Promise<ProfileLink[]> {
  return listProfileLinksByUserIds([userId])
}

/** Each user's links in display order. */
export async function listProfileLinksByUserIds(
  userIds: string[],
  query: QueryExecutor = read,
): Promise<ProfileLink[]> {
  const { rows } = await query<ProfileLink>(
    sql`/* listProfileLinks */
    SELECT pl.id, pl.user_id, pl.link_type, pl.sort_order, pl.url_id, u.url, pl.handle, pl.name, pl.image_id, pl.created_at, pl.updated_at,
      CASE WHEN public_delivery.placement_id IS NULL THEN NULL ELSE jsonb_build_object(
        'placement_id', placement.id, 'placement_revision', placement.revision, 'image_id', surface.image_id
      ) END AS image_placement
        FROM user_profile_links pl
        LEFT JOIN urls u ON u.id = pl.url_id
        LEFT JOIN image_surface_placements surface
          ON surface.user_profile_link_id = pl.id
          AND surface.image_id = pl.image_id
          AND surface.surface_kind = 'user-profile-link-image'
        LEFT JOIN media_placements placement
          ON placement.id = surface.placement_id AND placement.retired_at IS NULL
        LEFT JOIN view_publicly_projected_image_placements public_delivery
          ON public_delivery.placement_id = placement.id
          AND public_delivery.placement_revision = placement.revision
          AND public_delivery.image_id = surface.image_id
        WHERE pl.user_id = ANY(${userIds}::uuid[])
        ORDER BY pl.user_id ASC, pl.sort_order ASC, pl.id ASC`,
  )
  return rows
}

/** The publicly deliverable image placement of each given link; links without one are absent. */
export async function listProfileLinkImagePlacements(
  linkIds: string[],
): Promise<Map<string, ImagePlacementTuple>> {
  if (linkIds.length === 0) return new Map()
  const { rows } = await read<{ link_id: string; image_placement: ImagePlacementTuple }>(
    sql`/* listProfileLinkImagePlacements */
    SELECT pl.id AS link_id, jsonb_build_object(
        'placement_id', placement.id, 'placement_revision', placement.revision, 'image_id', surface.image_id
      ) AS image_placement
        FROM user_profile_links pl
        JOIN image_surface_placements surface
          ON surface.user_profile_link_id = pl.id
          AND surface.image_id = pl.image_id
          AND surface.surface_kind = 'user-profile-link-image'
        JOIN media_placements placement
          ON placement.id = surface.placement_id AND placement.retired_at IS NULL
        JOIN view_publicly_projected_image_placements public_delivery
          ON public_delivery.placement_id = placement.id
          AND public_delivery.placement_revision = placement.revision
          AND public_delivery.image_id = surface.image_id
        WHERE pl.id = ANY(${linkIds}::uuid[])`,
  )
  return new Map(rows.map(row => [row.link_id, row.image_placement]))
}
