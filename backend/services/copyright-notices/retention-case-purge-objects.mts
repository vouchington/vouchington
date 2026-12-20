import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function claimCopyrightCaseObjects(
  query: TransactionQuery,
  noticeId: string,
  detached: ReadonlySet<string>,
  pageSize: number,
): Promise<void> {
  if (!detached.size) return
  await query(sql`/* scopeCopyrightCaseObjectClaims */
    SELECT set_config('app.copyright_case_purge_notice_id', ${noticeId}, true),
      set_config('app.copyright_case_purge_table', 'copyright_notice_evidence_artifacts', true),
      set_config('app.copyright_case_purge_claim_objects', 'on', true)`)

  // PostgreSQL returns canonical, lowercase UUIDs. Sort once before slicing so
  // every batch starts strictly above the previous batch's highest lock.
  const ids = [...detached].toSorted()
  for (let offset = 0; offset < ids.length; offset += pageSize) {
    const batch = ids.slice(offset, offset + pageSize)
    // no-mistakes-disable-next-line query-reached-per-item: Each call processes a bounded UUID batch. The reference check needs a fresh statement after the ordered lock.
    await claimObjectBatch(query, noticeId, batch) // oxlint-disable-line no-await-in-loop -- Keep registry locks in ascending order across batches.
  }
}

async function claimObjectBatch(
  query: TransactionQuery,
  noticeId: string,
  ids: string[],
): Promise<void> {
  // lock-reason: prevents: deleting newly attached evidence or losing the last unlink; writer: fn_reject_copyright_missing_storage_object and competing case purges.
  await query(sql`/* lockCopyrightCaseObjects */
    SELECT object.id FROM unnest(${ids}::uuid[]) AS candidate(id)
    JOIN copyright_notice_storage_objects object ON object.id = candidate.id
    ORDER BY object.id FOR NO KEY UPDATE OF object`)

  // A waiting statement cannot see an attach that only locked the registry row.
  // READ COMMITTED gives this second statement a fresh view of both reference tables.
  await query(sql`/* claimCopyrightCaseObjects */
    UPDATE copyright_notice_storage_objects object
    SET is_deletion_claimed = true, case_purge_key = ${noticeId}
    WHERE object.id = ANY(${ids}::uuid[]) AND NOT object.is_deletion_claimed
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_evidence_artifacts WHERE storage_object_id = object.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_email_intakes WHERE raw_storage_object_id = object.id
      )`)
}
