import { write } from '@data-stores/psql'
import { getImagesWorkLimit, imagesWorkConfig } from './work-limits.mts'

export async function admitTranscriptSpend(userId: string | null, seconds: number) {
  if (!userId) return false
  await imagesWorkConfig.waitForInitialization()
  const person = getImagesWorkLimit('media_transcript_person_seconds')
  const overall = getImagesWorkLimit('media_transcript_overall_seconds')
  // Primary read: a lagging replica could admit spend past the cap.
  // Concurrent admissions can each pass this count; the cap is best effort.
  const { rows } = await write<{ person: string; overall: string }>(
    `/* mediaTranscriptSpend */
 SELECT coalesce(sum(duration_seconds) FILTER (WHERE user_id=$1),0)::text AS person,
        coalesce(sum(duration_seconds),0)::text AS overall
 FROM media_transcript_paid_attempts
 WHERE id >= fn_min_uuidv7(now()-interval '24 hours')`,
    [userId],
  )
  const used = rows[0]
  return (
    Number(used?.person ?? 0) + seconds <= person && Number(used?.overall ?? 0) + seconds <= overall
  )
}

export async function recordPaidTranscriptAttempt(id: string, lease: Date, limit: number) {
  const recorded = await write(
    `/* recordPaidTranscriptAttempt */
     WITH charged AS (
       UPDATE media_uploads
       SET transcript_attempts=transcript_attempts+1
       WHERE id=$1 AND transcript_requested_at=$2 AND transcript_completed_at IS NULL
         AND transcript_attempts < $3
       RETURNING user_id, duration_seconds
     )
     INSERT INTO media_transcript_paid_attempts (user_id, duration_seconds)
     SELECT user_id, duration_seconds FROM charged
     RETURNING id`,
    [id, lease, limit],
  )
  return Boolean(recorded.rowCount)
}

export async function finishCompletedTranscript(id: string) {
  await write(
    `/* finishCompletedMediaTranscript */ UPDATE media_uploads SET next_attempt_at=NULL
     WHERE id=$1 AND transcript_completed_at IS NOT NULL
       AND (moderation_completed_at IS NOT NULL
         OR NOT EXISTS (
           SELECT 1 FROM media_placements p
           WHERE p.id=media_uploads.id AND p.copyright_withheld_at IS NULL AND p.retired_at IS NULL
         ))`,
    [id],
  )
}

export async function stopTranscriptRetries(id: string, limit: number) {
  await write(
    `/* stopMediaTranscriptRetries */ UPDATE media_uploads
     SET transcript_requested_at=NULL, next_attempt_at=NULL
     WHERE id=$1 AND status='complete' AND transcript_completed_at IS NULL
       AND transcript_attempts >= $2`,
    [id, limit],
  )
}

const retireTranscriptSpendSql = `/* retireTranscriptSpend */
  DELETE FROM media_transcript_paid_attempts
  WHERE id IN (
    SELECT id FROM media_transcript_paid_attempts
    WHERE id < fn_min_uuidv7(now()-interval '24 hours')
    ORDER BY id LIMIT $1
  )
  AND id < fn_min_uuidv7(now()-interval '24 hours')`

export async function retireTranscriptSpend(limit: number) {
  await imagesWorkConfig.waitForInitialization()
  const budget = getImagesWorkLimit('media_transcript_overall_seconds')
  let retired = 0
  while (retired < budget) {
    const page = Math.min(limit, budget - retired)
    // no-mistakes-disable-next-line query-reached-per-item: each delete stays at cleanup_batch_size, and the next oldest page is selected only after this delete finishes.
    const deleted = await write(retireTranscriptSpendSql, [page]) // oxlint-disable-line no-await-in-loop -- the next oldest page is selected only after this delete finishes.
    const count = deleted.rowCount ?? 0
    retired += count
    if (count < page) return
  }
}
