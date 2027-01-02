import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import { write } from '@data-stores/psql'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { createOpenAIModeration } from './request.mts'
import { recordModeratorActions } from '@services/moderator-actions'
import { getModerationSystemUserId } from '@services/users/system-users'
import { getImagesWorkLimit, imagesWorkConfig } from '@services/images/work-limits'
import { getMediaModerationUrl, listMediaPosterKeys } from '@services/images/media-storage'
import type { TranscriptSegment } from '@services/images/media-transcript-parse'

const MODERATION_TIMEOUT_MS = 10_000

type ModerationWork = {
  content_type: string
  transcript_segments: TranscriptSegment[] | null
  transcript_completed_at: Date | null
  moderation_completed_at: Date | null
  moderation_attempts: number
  available: boolean
}

export async function moderateMediaUpload(id: string) {
  // Primary read: the moderation lease and completion are work state.
  const { rows } = await write<ModerationWork>(
    `/* readMediaModerationWork */
 SELECT m.content_type,m.transcript_segments,m.transcript_completed_at,m.moderation_completed_at,
 m.moderation_attempts,
 EXISTS (SELECT 1 FROM media_placements p WHERE p.id=m.id
   AND p.copyright_withheld_at IS NULL AND p.retired_at IS NULL) AS available
 FROM media_uploads m JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL
 WHERE m.id=$1 AND m.status='complete'`,
    [id],
  )
  const row = rows[0]
  if (!row?.transcript_completed_at || row.moderation_completed_at) return
  await imagesWorkConfig.waitForInitialization()
  const limit = getImagesWorkLimit('media_moderation_attempts')
  if (row.moderation_attempts >= limit) {
    await stopModerationRetries(id)
    return
  }
  if (!(await isFeatureFlagEnabled('privateMediaUploads'))) {
    await deferModeration(id)
    return
  }
  // A withheld or retired placement is woken again when that decision changes.
  if (!row.available) {
    await stopModerationRetries(id)
    return
  }
  const claimed = await write<{ moderation_requested_at: Date }>(
    `/* claimMediaModeration */ UPDATE media_uploads
     SET moderation_requested_at=date_trunc('milliseconds', now()),
         moderation_attempts=moderation_attempts+1,
         next_attempt_at=now()+interval '10 minutes'
     WHERE id=$1 AND status='complete' AND transcript_completed_at IS NOT NULL
       AND moderation_completed_at IS NULL AND moderation_attempts < $2
       AND (moderation_requested_at IS NULL
         OR moderation_requested_at < now()-interval '10 minutes')
       AND EXISTS (SELECT 1 FROM users WHERE id=media_uploads.user_id AND deleted_at IS NULL)
     RETURNING moderation_requested_at`,
    [id, limit],
  )
  const lease = claimed.rows[0]?.moderation_requested_at
  if (!lease) return
  try {
    const results = await checkMedia(id, row)
    const flagged = results.some(result => result.flagged)
    // Record the audit before completion so a failed insert stays retryable.
    if (flagged) await recordFlaggedMedia(id)
    await write(
      `/* finishMediaModeration */ UPDATE media_uploads
       SET moderation_results=$2::jsonb,
           moderation_completed_at=date_trunc('milliseconds', now()),
           moderation_flagged_at=CASE WHEN $4 THEN date_trunc('milliseconds', now()) END,
           next_attempt_at=NULL
       WHERE id=$1 AND status='complete' AND moderation_completed_at IS NULL
         AND moderation_requested_at=$3
         AND EXISTS (SELECT 1 FROM users WHERE id=media_uploads.user_id AND deleted_at IS NULL)`,
      [id, JSON.stringify(results), lease, flagged],
    )
  } catch (err) {
    await write(
      `/* releaseMediaModerationClaim */ UPDATE media_uploads
       SET moderation_requested_at=NULL, next_attempt_at=now()+interval '10 minutes'
       WHERE id=$1 AND moderation_completed_at IS NULL AND moderation_requested_at=$2`,
      [id, lease],
    )
    if ((await readAttempts(id)) >= limit) await stopModerationRetries(id)
    throw err
  }
}

async function checkMedia(id: string, row: ModerationWork) {
  // Local and test runs use a stand-in. A deployed check fails closed on provider errors.
  if (!isDeployedEnvironment()) return [{ flagged: false }]
  const texts: string[] = []
  for (const segment of row.transcript_segments ?? []) if (segment.text) texts.push(segment.text)
  const frames = row.content_type.startsWith('video/')
    ? await listMediaPosterKeys(id, getImagesWorkLimit('media_moderation_frames'))
    : []
  if (row.content_type.startsWith('video/') && frames.length === 0)
    throw new Error('Media moderation frames are missing')
  const urls = await Promise.all(frames.map(key => getMediaModerationUrl(key)))
  if (texts.length === 0 && urls.length === 0) return [{ flagged: false }]
  return createOpenAIModeration(texts, urls, { timeoutMs: MODERATION_TIMEOUT_MS })
}

async function recordFlaggedMedia(id: string) {
  const reason = `openai_media_moderation:${id}`
  // Primary read: a retry must see the audit row the previous attempt wrote.
  const existing = await write(
    `/* readMediaModerationAudit */ SELECT 1 FROM moderator_actions WHERE reason=$1`,
    [reason],
  )
  if (existing.rowCount) return
  const actor = await getModerationSystemUserId()
  await recordModeratorActions(actor, [
    {
      actionType: 'remove',
      reason,
      metadata: { reason: 'openai_media_moderation', mediaUploadId: id },
    },
  ])
}

async function readAttempts(id: string) {
  // Primary read: the attempt count decides whether the sweep may retry.
  const { rows } = await write<{ moderation_attempts: number }>(
    `/* readMediaModerationAttempts */ SELECT moderation_attempts FROM media_uploads WHERE id=$1`,
    [id],
  )
  return rows[0]?.moderation_attempts ?? 0
}

async function deferModeration(id: string) {
  await write(
    `/* deferMediaModeration */ UPDATE media_uploads SET next_attempt_at=now()+interval '1 hour'
     WHERE id=$1 AND status='complete' AND moderation_completed_at IS NULL`,
    [id],
  )
}

async function stopModerationRetries(id: string) {
  await write(
    `/* stopMediaModerationRetries */ UPDATE media_uploads SET next_attempt_at=NULL
     WHERE id=$1 AND moderation_completed_at IS NULL`,
    [id],
  )
}
