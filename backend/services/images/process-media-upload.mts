import { createHash } from 'node:crypto'
import { write } from '@data-stores/psql'
import { dispatchMediaUpload, type MediaInput } from './media-uploads.mts'
import { readMediaObject, removeMediaObject, retainMediaObject } from './media-storage.mts'
import { getImagesWorkLimit } from './work-limits.mts'

function matches(type: string, b: Buffer) {
  if (b.length < 12) return false
  const magic = b.toString('latin1', 0, 4)
  const brand = b.toString('latin1', 8, 12)
  if (type === 'audio/wav') return magic === 'RIFF' && brand === 'WAVE'
  if (type === 'audio/mpeg') {
    let i = 0
    if (magic.startsWith('ID3')) {
      const size = b.subarray(6, 10)
      if (size.some(n => n > 127)) return false
      i = 10 + size.reduce((n, value) => 128 * n + value, 0)
    }
    return (
      b[i] === 255 &&
      (b[i + 1]! & 246) === 242 &&
      (b[i + 1]! & 24) !== 8 &&
      (b[i + 2]! & 12) !== 12 &&
      b[i + 2]! >> 4 > 0 &&
      b[i + 2]! >> 4 < 15
    )
  }
  if (b.toString('latin1', 4, 8) !== 'ftyp' || b.readUInt32BE(0) < 16 || b.length < 16) return false
  if (type === 'audio/mp4') return brand === 'M4A '
  if (type === 'video/quicktime') return brand === 'qt  '
  return ['isom', 'iso2', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1'].includes(brand)
}

async function verify(id: string, input: MediaInput) {
  const object = await readMediaObject(id)
  const body = object.Body
  const hash = createHash('sha256')
  const prefix = Buffer.alloc(Math.min(input.content_length, 65536))
  let length = 0
  for await (const chunk of body) {
    const bytes = Buffer.from(chunk)
    if (length + bytes.length > input.content_length) return null
    if (length < prefix.length) bytes.copy(prefix, length)
    hash.update(bytes)
    length += bytes.length
  }
  return length === input.content_length && matches(input.content_type, prefix)
    ? hash.digest()
    : null
}

type Work = MediaInput & {
  status: string
  user_id: string | null
  active: boolean
  expired: boolean
}
export async function processMediaUpload(id: string) {
  const result = await write<Work>(
    `/* readMediaWork */
 SELECT m.status,m.user_id,m.content_length,m.content_type,u.id IS NOT NULL AS active,
 m.created_at < now()-interval '24 hours' AS expired
 FROM media_uploads m LEFT JOIN users u ON m.user_id=u.id AND u.deleted_at IS NULL WHERE m.id=$1`,
    [id],
  )
  const row = result.rows[0]
  if (!row) return
  if (!row.active || row.status === 'deleted') {
    await removeMediaObject(id)
    await write(
      `/* acknowledgeMediaRemoval */
      WITH removed AS (
        DELETE FROM media_uploads WHERE id=$1 AND
          (user_id IS NULL OR (status='deleted' AND id < fn_min_uuidv7(now()-interval '24 hours')))
      )
      UPDATE media_uploads SET next_attempt_at=created_at+interval '24 hours'
      WHERE id=$1 AND status='deleted' AND user_id IS NOT NULL AND id >= fn_min_uuidv7(now()-interval '24 hours')`,
      [id],
    )
    return
  }
  if (row.status === 'complete') return
  if (row.status === 'processing' && !row.expired) {
    const digest = await verify(id, row)
    if (digest) {
      await retainMediaObject(id)
      const saved = await write(
        `/* finishMediaUpload */ UPDATE media_uploads SET sha256=$2,status='complete',next_attempt_at=NULL
       WHERE id=$1 AND status='processing' AND EXISTS (SELECT 1 FROM users WHERE users.id=media_uploads.user_id AND deleted_at IS NULL)`,
        [id, digest],
      )
      if (!saved.rowCount) {
        const current = await write(
          `/* checkMediaWinner */ SELECT id FROM media_uploads WHERE id=$1 AND status='complete'`,
          [id],
        )
        if (!current.rowCount) await removeMediaObject(id)
      }
      return
    }
  }
  const failed = await write(
    `/* failMediaUpload */ UPDATE media_uploads SET status='failed',next_attempt_at=now()+interval '10 minutes'
 WHERE id=$1 AND (status IN ('processing','failed') OR (status='pending' AND id < fn_min_uuidv7(now()-interval '1 hour')))`,
    [id],
  )
  if (failed.rowCount) {
    await removeMediaObject(id)
    await write(
      `/* acknowledgeFailedMedia */ UPDATE media_uploads SET next_attempt_at=NULL WHERE id=$1 AND status='failed'`,
      [id],
    )
  }
}

export async function recoverMediaUploads() {
  const limit = getImagesWorkLimit('cleanup_batch_size')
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
