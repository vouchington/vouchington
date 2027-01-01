import { write } from '@data-stores/psql'
import { isFeatureFlagEnabled } from '@services/feature-flags'

/** Private object eligibility only. Caller still owns viewer authorization. */
export async function canDeliverMediaObject(id: string, key: string): Promise<boolean> {
  if (key !== `uploads/${id}`) {
    const prefix = `derived/${id}/`
    if (!key.startsWith(prefix)) return false
    const parts = key.slice(prefix.length).split('/')
    if (parts.some(part => !part || part === '.' || part === '..')) return false
  }
  if (!(await isFeatureFlagEnabled('privateMediaUploads'))) return false
  // Primary read prevents a lagging replica from allowing withheld or deleted objects.
  const result = await write(
    `/* canDeliverMediaObject */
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
