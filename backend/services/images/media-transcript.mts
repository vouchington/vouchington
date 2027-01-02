import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import { vertexGeminiClient } from '@modules/model-providers/google-client'
import { getVertexAccessToken } from '@modules/vertex'
import { isPricedModel } from '@modules/model-providers/pricing'
import { write } from '@data-stores/psql'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { getImagesWorkLimit, imagesWorkConfig } from './work-limits.mts'
import { readMediaObject } from './media-storage.mts'
import {
  uploadGcsMedia,
  deleteGcsObject,
  gcsUri,
  removeStagedMediaTranscript,
} from './media-transcript-gcs.mts'
import {
  parseTranscript,
  TRANSCRIPT_PROMPT,
  TRANSCRIPT_SCHEMA,
  type TranscriptSegment,
} from './media-transcript-parse.mts'
import {
  admitTranscriptSpend,
  finishCompletedTranscript,
  recordPaidTranscriptAttempt,
  stopTranscriptRetries,
} from './media-transcript-spend.mts'

const INLINE_BYTES = 20 * 1024 * 1024

type TranscriptWork = {
  user_id: string | null
  content_type: string
  content_length: number
  duration_seconds: number | null
  transcript_completed_at: Date | null
  transcript_attempts: number
  available: boolean
}

export async function transcribeMediaUpload(id: string) {
  // Primary read: transcript lease and completion are work state.
  const { rows } = await write<TranscriptWork>(
    `/* readMediaTranscriptWork */
 SELECT m.user_id,m.content_type,m.content_length,m.duration_seconds,m.transcript_completed_at,
 m.transcript_attempts,
 EXISTS (SELECT 1 FROM media_placements p WHERE p.id=m.id
   AND p.copyright_withheld_at IS NULL AND p.retired_at IS NULL) AS available
 FROM media_uploads m JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL
 WHERE m.id=$1 AND m.status='complete'`,
    [id],
  )
  const row = rows[0]
  if (!row) return
  if (row.transcript_completed_at) {
    if (!row.available) await removeStagedMediaTranscript(id)
    await finishCompletedTranscript(id)
    return
  }
  await imagesWorkConfig.waitForInitialization()
  const limit = getImagesWorkLimit('media_transcript_attempts')
  if (row.transcript_attempts >= limit) {
    await stopTranscriptRetries(id, limit)
    await removeStagedMediaTranscript(id)
    return
  }
  if (!(await isFeatureFlagEnabled('privateMediaUploads'))) {
    await deferTranscript(id)
    return
  }
  if (!row.available) {
    await removeStagedMediaTranscript(id)
    await deferTranscript(id)
    return
  }
  if (!row.duration_seconds) throw new Error('Missing media duration')
  if (!(await admitTranscriptSpend(row.user_id, row.duration_seconds))) {
    await deferTranscript(id)
    return
  }
  const claimed = await write<{ transcript_requested_at: Date }>(
    `/* claimMediaTranscript */ UPDATE media_uploads
     SET transcript_requested_at=date_trunc('milliseconds', now()),
         next_attempt_at=now()+interval '10 minutes'
     WHERE id=$1 AND status='complete' AND transcript_completed_at IS NULL
       AND transcript_attempts < $2
       AND (transcript_requested_at IS NULL
         OR transcript_requested_at < now()-interval '10 minutes')
       AND EXISTS (SELECT 1 FROM users WHERE id=media_uploads.user_id AND deleted_at IS NULL)
     RETURNING transcript_requested_at`,
    [id, limit],
  )
  const lease = claimed.rows[0]?.transcript_requested_at
  if (!lease) return
  try {
    const segments = await produceTranscript(id, row, lease, limit)
    await write(
      `/* finishMediaTranscript */ UPDATE media_uploads
       SET transcript_segments=$2::jsonb, transcript_completed_at=date_trunc('milliseconds', now()),
           next_attempt_at=now()
       WHERE id=$1 AND status='complete' AND transcript_completed_at IS NULL
         AND transcript_requested_at=$3
         AND EXISTS (SELECT 1 FROM users WHERE id=media_uploads.user_id AND deleted_at IS NULL)`,
      [id, JSON.stringify(segments), lease],
    )
  } catch (err) {
    await write(
      `/* releaseMediaTranscriptClaim */ UPDATE media_uploads
       SET transcript_requested_at=NULL
       WHERE id=$1 AND transcript_completed_at IS NULL AND transcript_requested_at=$2`,
      [id, lease],
    )
    await stopTranscriptRetries(id, limit)
    if ((await readAttempts(id)) >= limit) await removeStagedMediaTranscript(id)
    throw err
  }
}

async function readAttempts(id: string) {
  // Primary read: the attempt count decides whether the sweep may retry.
  const { rows } = await write<{ transcript_attempts: number }>(
    `/* readMediaTranscriptAttempts */ SELECT transcript_attempts FROM media_uploads WHERE id=$1`,
    [id],
  )
  return rows[0]?.transcript_attempts ?? 0
}

async function deferTranscript(id: string) {
  await write(
    `/* deferMediaTranscript */ UPDATE media_uploads SET next_attempt_at=now()+interval '1 hour'
     WHERE id=$1 AND status='complete' AND transcript_completed_at IS NULL`,
    [id],
  )
}

async function produceTranscript(
  id: string,
  row: TranscriptWork,
  lease: Date,
  limit: number,
): Promise<TranscriptSegment[]> {
  if (!isDeployedEnvironment()) {
    if (!(await recordPaidTranscriptAttempt(id, lease, limit)))
      throw new Error('Transcript attempt was not recorded')
    return []
  }
  const model = process.env.MEDIA_TRANSCRIPT_MODEL?.trim()
  if (!model || !isPricedModel('gemini', model))
    throw new Error('MEDIA_TRANSCRIPT_MODEL is required')
  const mime = geminiMime(row.content_type)
  const media =
    row.content_length <= INLINE_BYTES
      ? {
          inlineData: {
            mimeType: mime,
            data: (await readInlineMedia(id, row.content_length)).toString('base64'),
          },
        }
      : await stageMedia(id, row.content_length, mime)
  try {
    await getVertexAccessToken()
    if (!(await recordPaidTranscriptAttempt(id, lease, limit)))
      throw new Error('Transcript attempt was not recorded')
    const response = await vertexGeminiClient(model, {
      contents: [{ role: 'user', parts: [{ text: TRANSCRIPT_PROMPT }, media] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: TRANSCRIPT_SCHEMA,
      },
    })
    return parseTranscript(response, getImagesWorkLimit('media_transcript_segments'))
  } finally {
    if ('fileData' in media) await deleteGcsObject(`media-transcripts/${id}`)
  }
}

async function stageMedia(id: string, length: number, mime: string) {
  const key = `media-transcripts/${id}`
  // ast-grep-ignore: no-three-sequential-awaits -- the previous staged object is deleted before the current upload is read and written to the same key
  await deleteGcsObject(key)
  const { Body } = await readMediaObject(id)
  await uploadGcsMedia(Body, key, mime, length)
  return { fileData: { mimeType: mime, fileUri: gcsUri(key) } }
}

async function readInlineMedia(id: string, length: number) {
  const { Body } = await readMediaObject(id)
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of Body) {
    size += chunk.byteLength
    if (size > length) throw new Error('Media length changed')
    chunks.push(chunk)
  }
  if (size !== length) throw new Error('Media length changed')
  return Buffer.concat(chunks)
}

function geminiMime(type: string) {
  return type === 'audio/mp4' ? 'audio/m4a' : type
}
