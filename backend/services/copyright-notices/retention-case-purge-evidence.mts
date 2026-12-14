import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { isCopyrightEvidenceRetentionDeletionEnabled } from './config.mts'
import { deleteCopyrightEvidenceObjectVersionPage } from './evidence-object-version-page.mts'

/** Process one version page. A second claim is lookahead for the same job's continuation. */
export async function deleteClaimedCopyrightCaseObjectPage(
  noticeId: string,
  versionLimit: number,
): Promise<boolean> {
  if (!(await isCopyrightEvidenceRetentionDeletionEnabled())) return false
  const { rows } = await write<{ id: string; storage_key: string }>(sql`
    /* readCopyrightCaseObjectClaim */
    SELECT id, storage_key FROM copyright_notice_storage_objects
    WHERE case_purge_key = ${noticeId}
    ORDER BY id LIMIT 2`)
  const claim = rows[0]
  if (!claim) return false
  const page = await deleteCopyrightEvidenceObjectVersionPage(claim.storage_key, versionLimit)
  if (page.hasMore) {
    if (page.scanned === 0) throw new Error('Copyright evidence deletion made no progress')
    return true
  }
  await write(sql`/* releaseCompletedCopyrightCaseObjectClaim */
      DELETE FROM copyright_notice_storage_objects
      WHERE id = ${claim.id} AND case_purge_key = ${noticeId}`)
  return rows.length > 1
}
