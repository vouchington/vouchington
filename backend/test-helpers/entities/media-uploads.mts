import { write } from '@data-stores/psql'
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

export async function setTestUploadWithheld(id: string, withheld: boolean) {
  await write(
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
