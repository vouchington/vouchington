import { isFeatureFlagEnabled } from '@services/feature-flags'
import { conversionStatus, submitConversion } from './media-convert.mts'
import { createHash } from 'node:crypto'
import { write } from '@data-stores/psql'
import { dispatchMediaUpload, type MediaInput } from './media-uploads.mts'
import {
  purgeDerived,
  readMediaObject,
  removeMediaObject,
  retainMediaObject,
} from './media-storage.mts'
import { getImagesWorkLimit } from './work-limits.mts'
import { mkdtemp, rm, open } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { probeMedia } from './probe-media.mts'
import { transcribeMediaUpload } from './media-transcript.mts'
import { enqueueCreateMediaModeration } from '@queues/openai-moderation/enqueues'
import { removeStagedMediaTranscript } from './media-transcript-gcs.mts'
import { retireTranscriptSpend } from './media-transcript-spend.mts'

async function verify(id: string, input: MediaInput) {
  const dir = await mkdtemp(join(tmpdir(), 'upload-'))
  try {
    const path = join(dir, 'input')
    const hash = createHash('sha256')
    let length = 0
    await using file = await open(path, 'wx', 0o600)
    const { Body } = await readMediaObject(id)
    for await (const chunk of Body) {
      length += chunk.byteLength
      if (length > input.content_length) return 'invalid_length'
      hash.update(chunk)
      await file.writeFile(chunk)
    }
    if (length !== input.content_length) return 'invalid_length'
    const probe = await probeMedia(
      path,
      input.content_type,
      getImagesWorkLimit('media_duration_seconds'),
    )
    return typeof probe === 'string' ? probe : { probe, digest: hash.digest() }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

type Work = MediaInput & {
  conversion_job_id: string | null
  submitted_at: Date | null
  status: string
  user_id: string | null
  active: boolean
  expired: boolean
  available: boolean
}
export async function processMediaUpload(id: string) {
  const result = await write<Work>(
    `/* readMediaWork */
 SELECT m.submitted_at,m.conversion_job_id,m.status,m.user_id,m.content_length,m.content_type,u.id IS NOT NULL AS active,
 m.created_at < now()-interval '24 hours' AS expired,
 EXISTS (SELECT 1 FROM media_placements p WHERE p.id=m.id
   AND p.copyright_withheld_at IS NULL AND p.retired_at IS NULL) AS available
 FROM media_uploads m LEFT JOIN users u ON m.user_id=u.id AND u.deleted_at IS NULL WHERE m.id=$1`,
    [id],
  )
  const row = result.rows[0]
  if (!row) return
  const deleting = !row.active || row.status === 'deleted'
  if (row.status === 'complete' && !deleting) {
    await transcribeMediaUpload(id)
    await enqueueCreateMediaModeration(id)
    return
  }
  if (row.submitted_at && !(await reconcileConversion(id, row, deleting))) {
    const finished = await write<{ status: string }>(
      `/* readMediaStatus */ SELECT status FROM media_uploads WHERE id=$1`,
      [id],
    )
    if (finished.rows[0]?.status === 'complete' && !deleting) {
      await transcribeMediaUpload(id)
      await enqueueCreateMediaModeration(id)
    }
    return
  }
  if ((deleting || row.submitted_at) && !(await purgeDerived(id))) return
  if (deleting) {
    await removeMediaFiles(id)
    await acknowledgeMediaRemoval(id, 'deleted')
    return
  }
  let reason = row.submitted_at ? 'conversion_failed' : 'expired'
  if (row.status === 'processing' && !row.expired && !row.submitted_at) {
    if (!row.available || !(await isFeatureFlagEnabled('privateMediaUploads'))) return
    const verified = await verify(id, row)
    if (typeof verified === 'string') reason = verified
    else {
      if (!(await isFeatureFlagEnabled('privateMediaUploads'))) return
      await retainMediaObject(id)
      // lock-reason: prevents: claiming a stale allow decision. Writer: copyright withholding or placement retirement.
      // Wait for an in-flight placement update and recheck the row. A plain EXISTS
      // sees the old allow in the statement snapshot. Release before provider I/O.
      const claimed = await write(
        `/* claimMediaConversion */ UPDATE media_uploads
       SET submitted_at=date_trunc('milliseconds',now()),sha256=$2,duration_seconds=$3,next_attempt_at=now()+interval '10 minutes'
       WHERE id=$1 AND status='processing' AND submitted_at IS NULL AND EXISTS
       (SELECT 1 FROM users WHERE id=media_uploads.user_id AND deleted_at IS NULL)
       AND EXISTS (
         SELECT 1 FROM media_placements placement
         JOIN media_delivery_registry_records decision
           ON decision.placement_id=placement.id AND decision.placement_revision=placement.revision
          AND decision.media_upload_id=media_uploads.id
         WHERE placement.id=media_uploads.id AND placement.copyright_withheld_at IS NULL
           AND placement.retired_at IS NULL AND decision.desired_state='allow'
           AND decision.completed_at IS NOT NULL
         FOR SHARE OF placement
       )`,
        [id, verified.digest, Math.max(1, Math.ceil(verified.probe.seconds))],
      )
      if (!claimed.rowCount) return
      const job = await submitConversion(id, verified.probe)
      if (await recordConversion(id, job)) await processMediaUpload(id)
      return
    }
  }
  const failed = await write(
    `/* failMediaUpload */ UPDATE media_uploads SET status='failed',sha256=NULL,duration_seconds=NULL,transcript_segments=NULL,transcript_requested_at=NULL,transcript_completed_at=NULL,moderation_results=NULL,moderation_requested_at=NULL,moderation_completed_at=NULL,moderation_flagged_at=NULL,failure_reason=coalesce(failure_reason,$2),next_attempt_at=now()+interval '10 minutes'
 WHERE id=$1 AND submitted_at IS NOT DISTINCT FROM $3::timestamptz AND (status IN ('processing','failed') OR (status='pending' AND id < fn_min_uuidv7(now()-interval '1 hour')))`,
    [id, reason, row.submitted_at],
  )
  if (failed.rowCount) {
    await removeMediaFiles(id)
    await acknowledgeMediaRemoval(id, 'failed')
  }
}

async function removeMediaFiles(id: string) {
  await removeStagedMediaTranscript(id)
  await removeMediaObject(id)
}

// Keep the grant in the rolling quota until its original deadline. A concurrent
// owner deletion must keep its own cleanup work due.
async function acknowledgeMediaRemoval(id: string, status: 'failed' | 'deleted') {
  await write(
    `/* acknowledgeMediaRemoval */
      WITH removed AS (
        DELETE FROM media_uploads WHERE id=$1 AND
          (($2::media_upload_statuses='deleted' AND user_id IS NULL) OR (status=$2 AND id < fn_min_uuidv7(now()-interval '24 hours')))
      )
      UPDATE media_uploads SET next_attempt_at=created_at+interval '24 hours'
      WHERE id=$1 AND status=$2 AND user_id IS NOT NULL AND id >= fn_min_uuidv7(now()-interval '24 hours')`,
    [id, status],
  )
}

export async function recoverMediaUploads() {
  const limit = getImagesWorkLimit('cleanup_batch_size')
  await retireTranscriptSpend(limit)
  const { rows } = await write<{ id: string }>(
    `/* recoverMediaUploads */
 WITH due AS (
 SELECT id FROM media_uploads WHERE next_attempt_at<=now()
 ORDER BY next_attempt_at,id LIMIT $1
 ), orphan AS (
 SELECT id FROM media_uploads WHERE user_id IS NULL AND next_attempt_at IS NULL ORDER BY id LIMIT $1
 )
 UPDATE media_uploads SET next_attempt_at=now()+interval '10 minutes'
 WHERE id IN (SELECT id FROM due UNION SELECT id FROM orphan) RETURNING id`,
    [limit],
  )
  await Promise.all(rows.map(row => dispatchMediaUpload(row.id)))
}

export async function recordConversion(id: string, job: string) {
  const updated = await write(
    `/* recordMediaJob */ UPDATE media_uploads SET conversion_job_id=$2,next_attempt_at=now()
 WHERE id=$1 AND submitted_at IS NOT NULL AND (conversion_job_id IS NULL OR conversion_job_id=$2)
 AND status IN ('processing','deleted','failed')`,
    [id, job],
  )
  return Boolean(updated.rowCount)
}

// Cleanup is safe only after the provider has stopped writing. A successful
// conversion for a live owner keeps the files and ends processing here.
async function reconcileConversion(id: string, row: Work, deleting: boolean) {
  if (!row.conversion_job_id) return row.expired
  const state = await conversionStatus(row.conversion_job_id, deleting)
  if (state === 'MISSING' || state === 'ERROR' || state === 'CANCELED') return true
  if (state !== 'COMPLETE') return false
  if (deleting || row.status !== 'processing') return true
  await write(
    `/* finishMediaConversion */ UPDATE media_uploads SET status='complete',conversion_job_id=NULL,submitted_at=NULL,next_attempt_at=now()
    WHERE id=$1 AND status='processing' AND conversion_job_id=$2 AND EXISTS
    (SELECT 1 FROM users WHERE id=media_uploads.user_id AND deleted_at IS NULL)`,
    [id, row.conversion_job_id],
  )
  return false
}
