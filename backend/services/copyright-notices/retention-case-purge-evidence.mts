import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { isCopyrightEvidenceRetentionDeletionEnabled } from './config.mts'
import { deleteCopyrightEvidenceObjectVersionPage } from './evidence-object-version-page.mts'

/** Both a first attempt and a retry start from the committed case-scoped claims. */
export async function deleteClaimedCopyrightCaseObjects(
  noticeId: string,
  versionLimit: number,
): Promise<void> {
  for (;;) {
    // no-mistakes-disable-next-line query-reached-per-item: One committed claim and one bounded version page per iteration, with a pause check before each page.
    const completedPage = await deleteClaimedCopyrightCaseObjectPage(noticeId, versionLimit) // oxlint-disable-line no-await-in-loop -- A failed storage page keeps the claim before any later version or key is attempted.
    if (!completedPage) return
  }
}

async function deleteClaimedCopyrightCaseObjectPage(
  noticeId: string,
  versionLimit: number,
): Promise<boolean> {
  if (!(await isCopyrightEvidenceRetentionDeletionEnabled())) return false
  const { rows } = await write<{ id: string; storage_key: string }>(sql`
    /* readCopyrightCaseObjectClaim */
    SELECT id, storage_key FROM copyright_notice_storage_objects
    WHERE case_purge_key = ${noticeId}
    ORDER BY id LIMIT 1`)
  const claim = rows[0]
  if (!claim) return false
  const page = await deleteCopyrightEvidenceObjectVersionPage(claim.storage_key, versionLimit)
  if (!page.hasMore)
    await write(sql`/* releaseCompletedCopyrightCaseObjectClaim */
      DELETE FROM copyright_notice_storage_objects
      WHERE id = ${claim.id} AND case_purge_key = ${noticeId}`)
  return true
}
