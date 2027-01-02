import { waitForBlockedTestWriters } from '../postgres-lock-wait.mts'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
export async function ageMediaGrant(id: string, hours = 2) {
  const old = (
    await write<{ id: string }>(
      `/* ageMediaGrant */ UPDATE media_uploads SET id=uuidv7(make_interval(hours => -$2::integer)),next_attempt_at=now() WHERE id=$1 RETURNING id`,
      [id, hours],
    )
  ).rows[0]!.id
  return old
}

export async function insertTestMediaUpload(userId: string) {
  const { rows } = await write<{ id: string }>(
    `/* insertTestMediaUpload */
 INSERT INTO media_uploads(user_id,content_type,content_length) VALUES($1,'audio/wav',1024) RETURNING id`,
    [userId],
  )
  return rows[0]!.id
}

export async function setTestUploadWithheld(
  id: string,
  withheld: boolean,
  query: QueryExecutor = write,
) {
  await query(
    `/* setTestUploadWithheld */ UPDATE media_placements
     SET copyright_withheld_at = CASE WHEN $2 THEN now() END, revision = revision + 1
     WHERE id = $1`,
    [id, withheld],
  )
}

export async function readMediaExpiry(id: string) {
  const { rows } = await write<{ scheduled: boolean | null }>(
    `/* readMediaExpiry */ SELECT next_attempt_at=created_at+interval '24 hours' AS scheduled
    FROM media_uploads WHERE id=$1`,
    [id],
  )
  return rows[0]?.scheduled
}

export async function withholdDuringMediaClaim(id: string, process: () => Promise<void>) {
  await using holder = await beginTransaction()
  await setTestUploadWithheld(id, true, holder)
  const work = process()
  try {
    await waitForBlockedTestWriters(holder, 'claimMediaConversion', 1)
  } finally {
    await holder.commit()
    await work
  }
}

export async function detachTestMediaUpload(id: string) {
  await write(`/* detachDeletedMedia */ UPDATE media_uploads SET user_id=NULL WHERE id=$1`, [id])
}

export async function insertClaimedTestMediaUpload(userId: string) {
  const id = await insertTestMediaUpload(userId)
  await write(
    `/* claimWithoutJobId */ UPDATE media_uploads SET status='processing',submitted_at=now(),sha256=$2 WHERE id=$1`,
    [id, Buffer.alloc(32)],
  )
  return id
}

export async function readTestMediaTranscript(id: string) {
  const result = await write<{
    transcript_segments: unknown
    transcript_completed_at: Date | null
    duration_seconds: number | null
    next_attempt_at: Date | null
  }>(
    `/* readTestMediaTranscript */ SELECT transcript_segments,transcript_completed_at,duration_seconds,next_attempt_at
     FROM media_uploads WHERE id=$1`,
    [id],
  )
  return result.rows[0]
}

export async function setTestMediaContentLength(id: string, length: number) {
  await write(
    `/* setTestMediaContentLength */ UPDATE media_uploads SET content_length=$2 WHERE id=$1`,
    [id, length],
  )
}

export async function resetTestMediaTranscript(id: string) {
  await write(
    `/* resetTestMediaTranscript */ UPDATE media_uploads
     SET transcript_segments=NULL, transcript_requested_at=NULL, transcript_completed_at=NULL,
         transcript_attempts=0, next_attempt_at=now()-interval '1 hour',
         moderation_results=NULL, moderation_requested_at=NULL, moderation_completed_at=NULL,
         moderation_flagged_at=NULL, moderation_attempts=0
     WHERE id=$1`,
    [id],
  )
}

export async function readTestUploadWithheld(id: string) {
  const result = await write<{ withheld: boolean }>(
    `/* readTestUploadWithheld */ SELECT copyright_withheld_at IS NOT NULL AS withheld
     FROM media_placements WHERE id=$1`,
    [id],
  )
  return result.rows[0]?.withheld
}

export async function readTestMediaConversion(id: string) {
  const result = await write<{ conversion_job_id: string | null }>(
    `/* readTestMediaConversion */ SELECT conversion_job_id FROM media_uploads WHERE id=$1`,
    [id],
  )
  return result.rows[0]
}

export async function dueTestMediaTranscript(id: string) {
  await write(
    `/* dueTestMediaTranscript */ UPDATE media_uploads SET next_attempt_at=now() WHERE id=$1`,
    [id],
  )
}

export async function holdTestMediaTranscriptClaim(id: string) {
  await write(
    `/* holdFreshTranscriptClaim */ UPDATE media_uploads
     SET transcript_segments=NULL, transcript_completed_at=NULL,
         transcript_requested_at=now(), next_attempt_at=now(),
         moderation_results=NULL, moderation_requested_at=NULL, moderation_completed_at=NULL,
         moderation_flagged_at=NULL, moderation_attempts=0
     WHERE id=$1`,
    [id],
  )
}

export async function clearTestTranscriptSpend(userId: string) {
  await write(
    `/* clearTestTranscriptSpend */ DELETE FROM media_transcript_paid_attempts WHERE user_id=$1`,
    [userId],
  )
}

export async function readTestPaidAttempts(userId: string) {
  const result = await write<{ id: string; duration_seconds: number }>(
    `/* readTestPaidAttempts */ SELECT id, duration_seconds
     FROM media_transcript_paid_attempts WHERE user_id=$1 ORDER BY id`,
    [userId],
  )
  return result.rows
}

export async function readTestPaidAttemptsByIds(ids: string[]) {
  const result = await write<{ user_id: string | null; duration_seconds: number }>(
    `/* readClearedPaidAttempts */ SELECT user_id, duration_seconds
     FROM media_transcript_paid_attempts WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [ids],
  )
  return result.rows
}

export async function readTestTranscriptOverallSpend() {
  const result = await write<{ overall: string }>(
    `/* readTestTranscriptOverallSpend */ SELECT coalesce(sum(duration_seconds),0)::text AS overall
     FROM media_transcript_paid_attempts
     WHERE id >= fn_min_uuidv7(now()-interval '24 hours')`,
  )
  return Number(result.rows[0]?.overall ?? 0)
}

export async function insertExpiredTestPaidAttempts(userId: string, count: number) {
  const result = await write<{ id: string }>(
    `/* insertExpiredPaidAttempts */ INSERT INTO media_transcript_paid_attempts
       (id, user_id, duration_seconds)
     SELECT uuidv7(interval '-25 hours'), $1, 1
     FROM generate_series(1, $2)
     RETURNING id`,
    [userId, count],
  )
  return result.rows.map(row => row.id)
}

export async function readTestPaidAttemptIds(ids: string[]) {
  const result = await write<{ id: string }>(
    `/* readExpiredPaidAttempts */ SELECT id FROM media_transcript_paid_attempts
     WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  return result.rows
}

export async function deleteTestPaidAttempts(ids: string[]) {
  await write(
    `/* clearExpiredPaidAttempts */ DELETE FROM media_transcript_paid_attempts
     WHERE id = ANY($1::uuid[])`,
    [ids],
  )
}
