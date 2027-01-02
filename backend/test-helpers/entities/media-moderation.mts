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

export async function setTestMediaTranscriptText(id: string, text: string) {
  await write(
    `/* setTestMediaTranscriptText */ UPDATE media_uploads
     SET transcript_segments=$2::jsonb
     WHERE id=$1 AND transcript_completed_at IS NOT NULL`,
    [id, JSON.stringify([{ start_ms: 0, end_ms: 1, kind: 'speech', text }])],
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
