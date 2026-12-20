import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function boundClaimRace(query: TransactionQuery) {
  await query(sql`/* boundClaimRace */ SET LOCAL lock_timeout = '4s'`)
  await query(sql`/* boundClaimStatement */ SET LOCAL statement_timeout = '6s'`)
}

// Bypass the service upsert so only the insert trigger protects this reference.
export async function attachExistingEvidence(
  query: TransactionQuery,
  submissionId: string,
  key: string,
) {
  await query(sql`/* attachExistingEvidence */
    INSERT INTO copyright_notice_evidence_artifacts
      (copyright_notice_submission_id, storage_object_id, sha256, media_type_id, byte_size)
    SELECT ${submissionId}, o.id, a.sha256, a.media_type_id, a.byte_size
    FROM copyright_notice_storage_objects o
    JOIN copyright_notice_evidence_artifacts a ON a.storage_object_id = o.id
    WHERE o.storage_key = ${key} LIMIT 1`)
}

export async function readEvidenceClaims(keys: string[]) {
  const { rows } = await write<{
    claimed: boolean
    owner: string | null
    refs: number
  }>(sql`/* readEvidenceClaims */
    SELECT o.is_deletion_claimed AS claimed, o.case_purge_key AS owner,
      (SELECT count(*)::int FROM copyright_notice_evidence_artifacts a WHERE a.storage_object_id = o.id)
      + (SELECT count(*)::int FROM copyright_notice_email_intakes i WHERE i.raw_storage_object_id = o.id) AS refs
    FROM copyright_notice_storage_objects o WHERE o.storage_key = ANY(${keys})
    ORDER BY o.id`)
  return rows
}
