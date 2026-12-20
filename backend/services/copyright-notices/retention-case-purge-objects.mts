import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Each bounded page contributes only pointers it actually detached. */
export async function stageCopyrightCaseObjects(query: TransactionQuery): Promise<void> {
  await query(sql`/* stageCopyrightCaseObjects */
    CREATE TEMP TABLE copyright_purge_objects (id uuid PRIMARY KEY) ON COMMIT DROP`)
}

export async function claimCopyrightCaseObjects(
  query: TransactionQuery,
  noticeId: string,
): Promise<void> {
  await query(sql`/* scopeCopyrightCaseObjectClaims */
    SELECT set_config('app.copyright_case_purge_notice_id', ${noticeId}, true),
      set_config('app.copyright_case_purge_table', 'copyright_notice_evidence_artifacts', true),
      set_config('app.copyright_case_purge_claim_objects', 'on', true)`)

  // lock-reason: prevents: deleting newly attached evidence or losing the last unlink; writer: fn_reject_copyright_missing_storage_object and competing case purges.
  await query(sql`/* lockCopyrightCaseObjects */
    SELECT count(*) FROM (
      -- no-mistakes-disable-next-line postgres-bounded-statements: One primary-key match per distinct detached ID in this case. All pages must lock together in UUID order (jongleberry/no-mistakes#8190).
      SELECT object.id FROM copyright_notice_storage_objects object
      JOIN pg_temp.copyright_purge_objects candidate ON candidate.id = object.id
      ORDER BY object.id FOR NO KEY UPDATE OF object
    ) locked`)

  // A waiting statement cannot see an attach that only locked the registry row.
  // READ COMMITTED gives this second statement a fresh view of both reference tables.
  await query(sql`/* claimCopyrightCaseObjects */
    -- no-mistakes-disable-next-line postgres-bounded-statements: Only the staged IDs locked above can match. A cap would strand orphaned evidence after case deletion (jongleberry/no-mistakes#8190).
    UPDATE copyright_notice_storage_objects object
    SET is_deletion_claimed = true, case_purge_key = ${noticeId}
    FROM pg_temp.copyright_purge_objects candidate
    WHERE object.id = candidate.id AND NOT object.is_deletion_claimed
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_evidence_artifacts WHERE storage_object_id = object.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_email_intakes WHERE raw_storage_object_id = object.id
      )`)
}
