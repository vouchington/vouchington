import { beforePostgresTransactionQueryForTest } from '../injected-postgres-transactions.mts'
import { write } from '@data-stores/psql'
export async function completedUpload(owner: string, type: string, digest: Buffer) {
  const { rows } = await write<{ id: string }>(
    `/* createPrivateTestUpload */
    INSERT INTO media_uploads(user_id,content_type,content_length,status)
    VALUES ($1,$2,100,'processing') RETURNING id`,
    [owner, type],
  )
  const id = rows[0]!.id
  await write(
    `/* finishPrivateTestUpload */ UPDATE media_uploads SET status='complete', sha256=$2 WHERE id=$1`,
    [id, digest],
  )
  return id
}

export async function countUploadMatches(id: string) {
  const result = await write(
    `/* testUploadMatches */
    SELECT id FROM copyright_staydown_matches WHERE media_upload_id=$1 AND match_kind='exact' LIMIT 2`,
    [id],
  )
  return result.rowCount
}

export async function readStaffUploadTarget(noticeId: string) {
  const result = await write(
    `/* readStaffUploadTarget */
    SELECT binding.media_upload_id FROM copyright_notice_targets target
    JOIN copyright_notice_target_images binding ON binding.copyright_notice_target_id=target.id
    WHERE target.copyright_notice_id=$1 LIMIT 2`,
    [noticeId],
  )
  return result.rows
}

/** A competing writer can only take the case if delivery has not locked it yet. */
export function observeUploadCaseLock(id: string, noticeId: string) {
  const locks: boolean[] = []
  const stop = beforePostgresTransactionQueryForTest(
    '/* lockCopyrightPlacementTransitions */',
    values => values.some(value => Array.isArray(value) && value.includes(id)),
    async () => {
      // lock-reason: prevents: waiting on delivery while probing whether a concurrent case writer can enter; writer: prepareCopyrightAction.

      const result = await write(
        `/* probeUploadCaseLock */ SELECT id FROM copyright_notices WHERE id = $1 FOR UPDATE SKIP LOCKED`,
        [noticeId],
      )
      locks.push(result.rowCount === 0)
    },
  )
  return { locks, stop }
}
