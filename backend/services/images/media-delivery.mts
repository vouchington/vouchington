import { write } from '@data-stores/psql'
import { isFeatureFlagEnabled } from '@services/feature-flags'

function allowedKey(id: string, key: string) {
  if (key === `uploads/${id}`) return true
  const prefix = `derived/${id}/`
  if (!key.startsWith(prefix)) return false
  const parts = key.slice(prefix.length).split('/')
  return !parts.some(part => !part || part === '.' || part === '..')
}

async function placementAllows(id: string, requireTranscript: boolean) {
  // Primary read prevents a lagging replica from allowing withheld or deleted objects.
  const result = await write(
    `/* mediaPlacementAllows */
    SELECT 1 FROM media_uploads upload
    JOIN users owner ON owner.id = upload.user_id AND owner.deleted_at IS NULL
    JOIN media_placements placement ON placement.id = upload.id
    JOIN media_delivery_registry_records decision ON decision.placement_id = placement.id
      AND decision.placement_revision = placement.revision AND decision.media_upload_id = upload.id
    WHERE upload.id = $1 AND upload.status = 'complete'
      AND ($2::boolean IS NOT TRUE OR upload.transcript_completed_at IS NOT NULL)
      AND placement.retired_at IS NULL AND placement.copyright_withheld_at IS NULL
      AND decision.desired_state = 'allow' AND decision.completed_at IS NOT NULL`,
    [id, requireTranscript],
  )
  return result.rowCount === 1
}

/** Owner reads stay available while publication checks are unfinished. */
export async function mediaPlacementAllowsOwnerRead(id: string): Promise<boolean> {
  return placementAllows(id, false)
}

/** Private object eligibility only. Caller still owns viewer authorization. */
export async function canDeliverMediaObject(id: string, key: string): Promise<boolean> {
  if (!allowedKey(id, key)) return false
  if (!(await isFeatureFlagEnabled('privateMediaUploads'))) return false
  if (!(await placementAllows(id, true))) return false
  // Child-safety screening for video is undecided, so converted media stays unpublished.
  return false
}
