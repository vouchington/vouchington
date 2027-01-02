import { randomBytes } from 'node:crypto'
import { write } from '@data-stores/psql'

export async function readTestMediaModeration(id: string) {
  const result = await write<{
    moderation_results: unknown
    moderation_completed_at: Date | null
    moderation_flagged_at: Date | null
    moderation_attempts: number
    next_attempt_at: Date | null
  }>(
    `/* readTestMediaModeration */ SELECT moderation_results,moderation_completed_at,
            moderation_flagged_at,moderation_attempts,next_attempt_at
     FROM media_uploads WHERE id=$1`,
    [id],
  )
  return result.rows[0]
}

export async function finishTestMediaTranscript(id: string) {
  await write(
    `/* finishTestMediaTranscript */ UPDATE media_uploads
     SET transcript_segments='[]'::jsonb,
         transcript_completed_at=date_trunc('milliseconds', now())
     WHERE id=$1 AND status='complete' AND transcript_completed_at IS NULL`,
    [id],
  )
}

export async function setTestMediaTranscriptText(id: string, text: string) {
  await setTestMediaTranscriptSegments(id, [text])
}

export async function setTestMediaTranscriptSegments(id: string, texts: string[]) {
  await write(
    `/* setTestMediaTranscriptSegments */ UPDATE media_uploads
     SET transcript_segments=$2::jsonb
     WHERE id=$1 AND transcript_completed_at IS NOT NULL`,
    [
      id,
      JSON.stringify(
        texts.map((text, index) => ({
          start_ms: index,
          end_ms: index + 1,
          kind: 'speech',
          text,
        })),
      ),
    ],
  )
}

export async function isolateTestMediaUploadDigest(id: string) {
  // Shared fixture bytes give every audio upload the same digest. A copyright staydown
  // entry for that digest would match another test's conversion of the same fixture.
  await write(
    `/* isolateTestMediaUploadDigest */ UPDATE media_uploads SET sha256=$2
     WHERE id=$1 AND status='complete'`,
    [id, randomBytes(32)],
  )
}

export async function restoreTestMediaPlacementSchedule(id: string) {
  // Stages the restore that lands after moderation has already read the placement as withheld.
  await write(
    `/* restoreTestMediaPlacement */ UPDATE media_placements
     SET copyright_withheld_at=NULL, revision=revision+1 WHERE id=$1`,
    [id],
  )
  await write(
    `/* scheduleTestMediaUpload */ UPDATE media_uploads SET next_attempt_at=now()
     WHERE id=$1 AND status='complete'`,
    [id],
  )
}

export async function replaceTestMediaModerationLease(id: string) {
  await write(
    `/* replaceTestMediaModerationLease */ UPDATE media_uploads
     SET moderation_requested_at=date_trunc('milliseconds', now()) + interval '1 second'
     WHERE id=$1 AND moderation_completed_at IS NULL`,
    [id],
  )
}

export async function countTestMediaModerationAudit(id: string) {
  const result = await write<{ n: number }>(
    `/* countTestMediaModerationAudit */ SELECT count(*)::int AS n FROM moderator_actions
     WHERE reason=$1`,
    [`openai_media_moderation:${id}`],
  )
  return result.rows[0]?.n ?? 0
}
