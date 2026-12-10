import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

export async function lockCopyrightGuestCapabilityCases(
  transaction: TransactionQuery,
  ids: readonly string[],
): Promise<void> {
  // lock-reason: prevents: taking capability locks before the case root when retirement triggers write the legal activity clock; writer: runLockedPage (evidence closeout) and deleteCopyrightCaseFinalTail.
  await transaction(sql`/* lockCopyrightGuestRetentionCases */
    SELECT notice.id FROM copyright_notices notice
    JOIN copyright_notice_guest_capabilities capability
      ON capability.copyright_notice_id = notice.id
    WHERE capability.id = ANY(${[...ids]}::uuid[])
    ORDER BY notice.id FOR KEY SHARE OF notice`)
}

/** Expired capabilities with no filing can be deleted. */
export async function deleteExpiredCopyrightGuestCapabilities(
  transaction: TransactionQuery,
  ids: readonly string[],
  cutoff: Date,
): Promise<number> {
  const { rows } = await transaction<{ deleted_count: number }>(sql`
    /* deleteExpiredCopyrightGuestCapabilities */
    WITH deleted AS (
      DELETE FROM copyright_notice_guest_capabilities capability
      WHERE capability.id = ANY(${[...ids]}::uuid[])
        AND capability.expires_at <= ${cutoff}
        -- A scalar lookup keeps the submission probe keyed to each expired page candidate.
        AND (
          SELECT TRUE FROM copyright_notice_submissions submission
          WHERE submission.copyright_notice_guest_capability_id = capability.id
          LIMIT 1
        ) IS NULL
      RETURNING 1
    )
    SELECT COUNT(*)::int AS deleted_count FROM deleted`)
  return rows[0]!.deleted_count
}
