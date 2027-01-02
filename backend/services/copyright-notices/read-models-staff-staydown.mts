import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { getImagePlacementsForCopyright } from '@services/images/placements'
import { isCopyrightStaydownMatchingEnabled } from './config.mts'
import { groupByNotice } from './read-models-staff-group.mts'
import type { CopyrightStaffCase } from './read-models-staff-types.mts'

const MATCHES_PER_CASE = 25

/**
 * Unreviewed copies of confirmed images or private uploads, oldest first. Private uploads have a null image_id.
 * Exact-copy matches always appear; perceptual matches appear only while
 * `copyright.staydownMatching` is on.
 */
export async function selectStaffStaydownMatches(
  noticeIds: readonly string[],
  query: TransactionQuery,
) {
  const staydownMatching = await isCopyrightStaydownMatchingEnabled()
  const { rows } = await query<
    Omit<CopyrightStaffCase['staydown_matches'][number], 'image_placement'> & {
      copyright_notice_id: string
      candidate_placement_id: string | null
    }
  >(sql`
    /* getPendingCopyrightStaffCase:staydownMatches */
    SELECT requested.notice_id AS copyright_notice_id, match.id, match.image_id, match.media_upload_id, match.registered_media_upload_id,
      match.registered_image_id, match.target_id, match.uploaded_by_id, match.match_kind,
      match.hamming_distance, match.matched_at, uploader.username AS uploaded_by_username,
      CASE WHEN match.uploaded_by_id IS NULL THEN NULL ELSE uploader.id IS NULL END AS uploaded_by_is_deleted,
      COALESCE(post_candidate.placement_id, surface_candidate.placement_id) AS candidate_placement_id
    FROM unnest(${noticeIds}::uuid[]) AS requested(notice_id)
    CROSS JOIN LATERAL (
      SELECT staydown_match.id, staydown_match.image_id, staydown_match.media_upload_id, entry.media_upload_id AS registered_media_upload_id,
        entry.image_id AS registered_image_id, target.id AS target_id,
        staydown_match.uploaded_by_id, staydown_match.match_kind,
        staydown_match.hamming_distance, staydown_match.created_at AS matched_at
      FROM copyright_staydown_matches staydown_match
      JOIN copyright_staydown_entries entry ON entry.id = staydown_match.copyright_staydown_entry_id
      JOIN copyright_restrictions restriction ON restriction.id = entry.copyright_restriction_id
      JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
      WHERE target.copyright_notice_id = requested.notice_id
        AND staydown_match.reviewed_at IS NULL
        AND (${staydownMatching}::boolean OR staydown_match.match_kind = 'exact')
      ORDER BY staydown_match.id
      LIMIT ${MATCHES_PER_CASE + 1}
    ) AS match
    LEFT JOIN images uploaded_image ON uploaded_image.id = match.image_id
    LEFT JOIN users uploader ON uploader.id = match.uploaded_by_id AND uploader.deleted_at IS NULL
    -- Probe each image-indexed locator once before checking the chosen placement's policy.
    -- A denied candidate gives no preview rather than scanning every placement of reused bytes.
    LEFT JOIN LATERAL (
      SELECT binding.placement_id FROM image_placements binding
      JOIN media_placements mp ON mp.id = binding.placement_id
      WHERE binding.image_id = match.image_id
        AND mp.retired_at IS NULL
        AND mp.copyright_withheld_at IS NULL
      LIMIT 1
    ) post_candidate ON uploaded_image.upload_completed_at IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT surface.placement_id FROM image_surface_placements surface
      JOIN media_placements mp ON mp.id = surface.placement_id
      WHERE surface.image_id = match.image_id
        AND mp.retired_at IS NULL
        AND mp.copyright_withheld_at IS NULL
      LIMIT 1
    ) surface_candidate ON uploaded_image.upload_completed_at IS NOT NULL
  `)
  const placements = await getImagePlacementsForCopyright(
    [
      ...new Set(
        rows.flatMap(row => (row.candidate_placement_id ? [row.candidate_placement_id] : [])),
      ),
    ],
    { query },
  )
  const grouped = groupByNotice(
    rows.map(({ candidate_placement_id, ...match }) => {
      const placement = candidate_placement_id ? placements.get(candidate_placement_id) : null
      return {
        ...match,
        image_placement:
          placement &&
          placement.imageId === match.image_id &&
          !placement.deleted &&
          !placement.withheld &&
          !placement.safetyBlocked
            ? {
                image_id: placement.imageId,
                placement_id: placement.placementId,
                placement_revision: placement.revision,
              }
            : null,
      }
    }),
  )
  return new Map(
    [...grouped].map(([noticeId, matches]) => [
      noticeId,
      { matches: matches.slice(0, MATCHES_PER_CASE), hasMore: matches.length > MATCHES_PER_CASE },
    ]),
  )
}
