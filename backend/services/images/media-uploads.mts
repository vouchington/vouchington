import { mediaPlacementAllowsOwnerRead } from './media-delivery.mts'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { beginTransaction, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { mintUuidv7 } from '@modules/utils/ids'
import onError from '@modules/on-error'
import { enqueueMediaUpload } from '@queues/content-analysis/enqueues/image-jobs'
import createHttpError from 'http-errors'
import { getImagesWorkLimit, imagesWorkConfig } from './work-limits.mts'
import { signMediaPut, type MediaInput } from './media-storage.mts'

export type { MediaInput } from './media-storage.mts'
type State = { id: string; status: string }
export async function createMediaUpload(userId: string, input: MediaInput) {
  const { content_type: type, content_length: length } = input
  if (!['video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/mp4', 'audio/wav'].includes(type))
    throw createHttpError(400, 'Unsupported media type')
  await imagesWorkConfig.waitForInitialization()
  const max = getImagesWorkLimit(
    type.startsWith('audio/') ? 'media_audio_bytes' : 'media_video_bytes',
  )
  if (!Number.isSafeInteger(length) || length < 1 || length > max)
    throw createHttpError(400, 'Invalid media length')
  const id = mintUuidv7()
  const upload_url = await signMediaPut(id, input)
  await using tx = await beginTransaction()
  // lock-reason: prevents: parallel URL grants exceeding quota or escaping erasure. Writer: account deletion and other grants.
  const owner = await tx(
    `/* lockMediaUploader */ SELECT id FROM users WHERE id=$1 AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id=users.id AND lifted_at IS NULL) FOR NO KEY UPDATE`,
    [userId],
  )
  if (!owner.rowCount) throw createHttpError(403, 'Forbidden')
  const cap = getImagesWorkLimit('media_daily_cap')
  const quota = await tx<{ retry: number }>(
    `/* mediaUploadQuota */
 SELECT ceil(extract(epoch FROM uuid_extract_timestamp(id) + interval '24 hours' - statement_timestamp()))::integer AS retry
 FROM media_uploads WHERE user_id=$1 AND id >= fn_min_uuidv7(statement_timestamp()-interval '24 hours')
 ORDER BY id DESC LIMIT $2`,
    [userId, cap],
  )
  const oldest = quota.rows[cap - 1]
  if (oldest)
    throw createHttpError(429, 'Daily media upload limit reached', {
      headers: { 'Retry-After': String(Math.max(1, oldest.retry)) },
    })
  await tx(
    `/* createMediaUpload */ INSERT INTO media_uploads(id,user_id,content_type,content_length) VALUES ($1,$2,$3,$4)`,
    [id, userId, type, length],
  )
  await tx.commit()
  return {
    id,
    upload_url,
    headers: { 'content-type': type, 'if-none-match': '*', 'x-amz-tagging': 'pending=true' },
  }
}

export async function getMediaUpload(userId: string, id: string) {
  // Read owner status on the primary so a recent deletion cannot expose the upload.
  const result = await write<State>(
    `/* getMediaUpload */ SELECT m.id,m.status FROM media_uploads m JOIN users u ON u.id=m.user_id
 WHERE m.id=$1 AND m.user_id=$2 AND u.deleted_at IS NULL AND m.status <> 'deleted'`,
    [id, userId],
  )
  if (!result.rows[0]) throw createHttpError(404, 'Not found')
  const upload = result.rows[0]
  // Rollback keeps owner status and deletion available. No object can be delivered then.
  if (
    upload.status === 'complete' &&
    (await isFeatureFlagEnabled('privateMediaUploads')) &&
    !(await mediaPlacementAllowsOwnerRead(upload.id))
  )
    throw createHttpError(404, 'Not found')
  return upload
}

export async function completeMediaUpload(userId: string, id: string) {
  const result = await write<State>(
    `/* completeMediaUpload */
 UPDATE media_uploads SET status='processing', next_attempt_at=now()+interval '10 minutes'
 WHERE id=$1 AND user_id=$2 AND status='pending' AND id >= fn_min_uuidv7(now()-interval '1 hour')
 AND EXISTS (SELECT 1 FROM users WHERE id=$2 AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id=users.id AND lifted_at IS NULL))
 RETURNING id,status`,
    [id, userId],
  )
  if (!result.rows[0]) return getMediaUpload(userId, id)
  await dispatchMediaUpload(id)
  return result.rows[0]
}

export async function deleteMediaUpload(userId: string, id: string) {
  const result = await write(
    `/* deleteMediaUpload */ UPDATE media_uploads SET status='deleted',sha256=NULL,
   duration_seconds=NULL,transcript_segments=NULL,transcript_requested_at=NULL,transcript_completed_at=NULL,
   moderation_results=NULL,moderation_requested_at=NULL,moderation_completed_at=NULL,moderation_flagged_at=NULL,
   next_attempt_at=now()
 WHERE id=$1 AND user_id=$2 AND status <> 'deleted'`,
    [id, userId],
  )
  if (!result.rowCount) throw createHttpError(404, 'Not found')
  await dispatchMediaUpload(id)
}

export async function scheduleMediaUpload(id: string, options?: QueryOptions) {
  const execute = options?.query ?? write
  await execute(
    `/* scheduleMediaUpload */ UPDATE media_uploads SET next_attempt_at=now()
     WHERE id=$1 AND status='complete'`,
    [id],
  )
}

export async function wakeMediaUpload(id: string) {
  await scheduleMediaUpload(id)
  await dispatchMediaUpload(id)
}

// A failed handoff leaves a due row for the hourly sweep.
export async function dispatchMediaUpload(id: string) {
  try {
    await enqueueMediaUpload(id)
  } catch (err) {
    onError(err as Error)
  }
}
