import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Shared eligibility predicate for exact-copy copyright staydown alerts.
 *
 * Rules:
 * - Only completed, non-deleted images qualify.
 * - Any image record other than the confirmed entry's own record (`image.id <> entry.image_id`)
 *   always matches, even when unused/unplaced or withheld by another case.
 * - The confirmed entry's own image record matches only when it has at least one live,
 *   unwithheld placement that is NOT a target of the entry's own copyright notice. This prevents
 *   self-alerts on reconciliation replays and while withholding of the case's target(s) is still
 *   in flight.
 *
 * Aliases are expected to be `image`, `entry`, and `restriction` (the standard aliases used by
 * staydown exact-match inserts and backfill queries).
 */
export function staydownExactMatchCandidateEligibleSql(): SQLStatement {
  return sql`image.deleted_at IS NULL
    AND image.upload_completed_at IS NOT NULL
    AND (
      image.id <> entry.image_id
      OR EXISTS (
        SELECT 1 FROM image_placements binding
        JOIN media_placements mp ON mp.id = binding.placement_id
        WHERE binding.image_id = image.id
          AND mp.retired_at IS NULL
          AND mp.copyright_withheld_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM copyright_notice_targets case_target
            WHERE case_target.copyright_notice_id = restriction.copyright_notice_id
              AND case_target.placement_id = binding.placement_id
          )
      )
      OR EXISTS (
        SELECT 1 FROM image_surface_placements surface
        JOIN media_placements mp ON mp.id = surface.placement_id
        WHERE surface.image_id = image.id
          AND mp.retired_at IS NULL
          AND mp.copyright_withheld_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM copyright_notice_targets case_target
            WHERE case_target.copyright_notice_id = restriction.copyright_notice_id
              AND case_target.placement_id = surface.placement_id
          )
      )
    )`
}
