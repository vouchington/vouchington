import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import { beginTransaction, write } from '@data-stores/psql'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { createOpenAIModeration } from './request.mts'
import { moderationRequests } from './media-moderation-batch.mts'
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
    await stopModerationRetries(id, true)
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
  let lease = claimed.rows[0]?.moderation_requested_at
  if (!lease) return
  try {
    const checked = await checkMedia(id, row, lease)
    lease = checked.lease
    await finishMediaModeration(id, lease, checked.results)
  } catch (err) {
    await releaseMediaModerationClaim(id, lease)
    if ((await readAttempts(id)) >= limit) await stopModerationRetries(id)
    throw err
  }
}

async function checkMedia(id: string, row: ModerationWork, claimedLease: Date) {
  // Local and test runs use a stand-in. A deployed check fails closed on provider errors.
  if (!isDeployedEnvironment()) return { results: [{ flagged: false }], lease: claimedLease }
  const texts: string[] = []
  for (const segment of row.transcript_segments ?? []) if (segment.text) texts.push(segment.text)
  const frames = row.content_type.startsWith('video/')
    ? await listMediaPosterKeys(id, getImagesWorkLimit('media_moderation_frames'))
    : []
  if (row.content_type.startsWith('video/') && frames.length === 0)
    throw new Error('Media moderation frames are missing')
  if (texts.length === 0 && frames.length === 0)
    return { results: [{ flagged: false }], lease: claimedLease }
  const results: Array<{ flagged: boolean }> = []
  let lease = claimedLease
  try {
    for (const part of moderationRequests(texts, frames)) {
      // ast-grep-ignore: no-three-sequential-awaits -- a frame URL is signed immediately before its request, and the lease is renewed only after that request finishes
      // oxlint-disable-next-line no-await-in-loop -- each frame is signed immediately before its own moderation request
      const urls = part.urls[0] ? [await getMediaModerationUrl(part.urls[0])] : []
      // oxlint-disable-next-line no-await-in-loop -- each bounded request must finish before the next one starts
      const batch = await createOpenAIModeration(part.texts, urls, {
        timeoutMs: MODERATION_TIMEOUT_MS,
      })
      results.push(...batch)
      // oxlint-disable-next-line no-await-in-loop -- the next request starts only after this lease renewal
      lease = await renewMediaModerationLease(id, lease)
    }
  } catch (err) {
    await releaseMediaModerationClaim(id, lease)
    throw err
  }
  return { results, lease }
}

async function releaseMediaModerationClaim(id: string, lease: Date) {
  await write(
    `/* releaseMediaModerationClaim */ UPDATE media_uploads
     SET moderation_requested_at=NULL, next_attempt_at=now()+interval '10 minutes'
     WHERE id=$1 AND moderation_completed_at IS NULL AND moderation_requested_at=$2`,
    [id, lease],
  )
}

async function renewMediaModerationLease(id: string, lease: Date) {
  const renewed = await write<{ moderation_requested_at: Date }>(
    `/* renewMediaModerationLease */ UPDATE media_uploads
     SET moderation_requested_at=date_trunc('milliseconds', now()),
         next_attempt_at=now()+interval '10 minutes'
     WHERE id=$1 AND moderation_completed_at IS NULL AND moderation_requested_at=$2
     RETURNING moderation_requested_at`,
    [id, lease],
  )
  const next = renewed.rows[0]?.moderation_requested_at
  if (!next) throw new Error('Media moderation lease lost')
  return next
}

const finishStatement = `/* finishMediaModeration */ UPDATE media_uploads
 SET moderation_results=$2::jsonb,
     moderation_completed_at=date_trunc('milliseconds', now()),
     moderation_flagged_at=CASE WHEN $4 THEN date_trunc('milliseconds', now()) END,
     next_attempt_at=NULL
 WHERE id=$1 AND status='complete' AND moderation_completed_at IS NULL
   AND moderation_requested_at=$3
   AND EXISTS (SELECT 1 FROM users WHERE id=media_uploads.user_id AND deleted_at IS NULL)
 RETURNING id`

async function finishMediaModeration(
  id: string,
  lease: Date,
  results: Array<{ flagged: boolean }>,
) {
  const flagged = results.some(result => result.flagged)
  if (!flagged) {
    await write(finishStatement, [id, JSON.stringify(results), lease, false])
    return
  }
  // The actor lookup uses the pool. Do it before this transaction holds a client.
  const actor = await getModerationSystemUserId()
  await using transaction = await beginTransaction()
  // ast-grep-ignore: no-three-sequential-awaits -- the finish update, the audit insert, and the commit share one transaction client
  const finished = await transaction(finishStatement, [id, JSON.stringify(results), lease, true])
  if (!finished.rowCount) {
    await transaction.commit()
    return
  }
  await recordModeratorActions(
    actor,
    [
      {
        actionType: 'remove',
        reason: `openai_media_moderation:${id}`,
        metadata: { reason: 'openai_media_moderation', mediaUploadId: id },
      },
    ],
    { query: transaction },
  )
  await transaction.commit()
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
async function stopModerationRetries(id: string, unavailable = false) {
  await write(
    `/* stopMediaModerationRetries */ UPDATE media_uploads SET next_attempt_at=NULL
     WHERE id=$1 AND status='complete' AND moderation_completed_at IS NULL
       AND ($2::boolean = false OR NOT EXISTS (SELECT 1 FROM media_placements p
         WHERE p.id=media_uploads.id AND p.copyright_withheld_at IS NULL AND p.retired_at IS NULL))`,
    [id, unavailable],
  )
}
