import { write } from '@data-stores/psql'

/** Owner reads stay available while publication checks are unfinished. */
export async function mediaPlacementAllowsOwnerRead(id: string): Promise<boolean> {
  // Primary read prevents a lagging replica from allowing withheld or deleted objects.
  const result = await write(
    `/* mediaPlacementAllows */
    SELECT 1 FROM media_uploads upload
    JOIN users owner ON owner.id = upload.user_id AND owner.deleted_at IS NULL
    JOIN media_placements placement ON placement.id = upload.id
    JOIN media_delivery_registry_records decision ON decision.placement_id = placement.id
      AND decision.placement_revision = placement.revision AND decision.media_upload_id = upload.id
    WHERE upload.id = $1 AND upload.status = 'complete'
      AND placement.retired_at IS NULL AND placement.copyright_withheld_at IS NULL
      AND decision.desired_state = 'allow' AND decision.completed_at IS NOT NULL`,
    [id],
  )
  return result.rowCount === 1
}
