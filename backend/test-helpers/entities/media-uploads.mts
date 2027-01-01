import { write } from '@data-stores/psql'
export async function ageMediaGrant(id: string) {
  const old = (
    await write<{ id: string }>(
      `/* ageMediaGrant */ UPDATE media_uploads SET id=uuidv7(interval '-2 hours'),next_attempt_at=now() WHERE id=$1 RETURNING id`,
      [id],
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
