import { beginTransaction, read, write, type QueryExecutor } from '@data-stores/psql'
import onError from '@modules/on-error'
import * as imageS3 from '@services/images/s3'
import sql from 'sql-template-strings'
import { getOpenaiModerationWorkLimit } from './work-limits.mts'

export type QuarantinePageRow = {
  id: string
  s3_key: string
  quarantined_at: Date | null
}

export async function quarantineFlaggedPage(page: readonly QuarantinePageRow[]): Promise<boolean> {
  const ids = page.map(row => row.id)
  await using transaction = await beginTransaction()
  await transaction(sql`/* markImagesQuarantinePending */
    UPDATE images
    SET quarantine_pending_at = COALESCE(quarantine_pending_at, NOW())
    WHERE id = ANY(${ids}::uuid[]) AND deleted_at IS NULL
  `)
  await transaction.commit()

  const distinctKeys = [...new Set(page.map(row => row.s3_key))]
  const confirmedKeys: string[] = []
  let copyFailed = false
  for (const s3Key of distinctKeys) {
    const alreadyQuarantined = page.some(row => row.s3_key === s3Key && row.quarantined_at !== null)
    if (!alreadyQuarantined) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- confirm each distinct quarantine copy before deleting any row referencing it
        await imageS3.copyImageToQuarantine({ s3_key: s3Key })
      } catch (err) {
        onError(err as Error)
        copyFailed = true
        break
      }
    }
    confirmedKeys.push(s3Key)
  }
  if (confirmedKeys.length > 0) {
    await write(sql`/* deleteFlaggedImage:quarantined */
      UPDATE images
      SET quarantined_at = COALESCE(quarantined_at, NOW()), quarantine_s3_key = s3_key
      WHERE id = ANY(${ids}::uuid[])
        AND s3_key = ANY(${confirmedKeys}::text[])
        AND quarantine_pending_at IS NOT NULL
    `)
  }
  return !copyFailed
}

export async function listPendingImageQuarantinePage({
  query = read,
}: { query?: QueryExecutor } = {}): Promise<Array<{ id: string }>> {
  const batchSize = getOpenaiModerationWorkLimit('image_quarantine_batch_size')
  const { rows } = await query<{ id: string }>(sql`/* reconcilePendingImageQuarantines */
    SELECT id FROM images
    WHERE quarantine_pending_at IS NOT NULL AND deleted_at IS NULL
    ORDER BY quarantine_pending_at, id
    LIMIT ${batchSize}
  `)
  return rows
}
