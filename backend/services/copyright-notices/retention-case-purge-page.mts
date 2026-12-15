import { beginBoundedTransaction } from '@data-stores/psql'
import { getCopyrightCasePurgePageSize } from '@queues/psql/enqueues/ordering-config'
import { isCopyrightEvidenceRetentionDeletionEnabled } from './config.mts'
import { copyrightCasePurgeEligibilitySql } from './retention-case-purge-eligibility.mts'
import {
  lockCopyrightCasePurgeParties,
  recheckCopyrightCasePurgeParties,
} from './retention-case-purge-parties.mts'
import { lockCopyrightNoticeForLegalWrite } from './last-legal-activity.mts'
import sql from 'sql-template-strings'
import { deleteClaimedCopyrightCaseObjectPage } from './retention-case-purge-evidence.mts'
import { runCopyrightCasePurge } from './retention-case-purge-phases.mts'

type EligibleNotice = { id: string; jurisdiction: string; last_legal_activity_at: Date }

/** Commit case erasure before issuing any object-storage deletes. */
export async function purgeCopyrightCase(
  noticeId: string,
  now = new Date(),
): Promise<boolean | 'more'> {
  if (!(await isCopyrightEvidenceRetentionDeletionEnabled())) return false
  const purged = await commitCopyrightCasePurge(noticeId, now)
  if (await deleteClaimedCopyrightCaseObjectPage(noticeId, getCopyrightCasePurgePageSize()))
    return 'more'
  return purged
}

async function commitCopyrightCasePurge(noticeId: string, now: Date): Promise<boolean> {
  await using query = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  // Bound the total wait for hold placement and account deletion across all child batches.
  await query(sql`/* setCopyrightCasePurgeTransactionBudget */
    SET LOCAL transaction_timeout = '30s'`)
  const parties = await lockCopyrightCasePurgeParties(query, noticeId)
  if (!(await lockCopyrightNoticeForLegalWrite(query, noticeId))) return false
  if (await recheckCopyrightCasePurgeParties(query, noticeId, parties)) {
    await query.commit()
    return false
  }
  const { rows: eligible } = await query<EligibleNotice>(
    copyrightCasePurgeEligibilitySql(noticeId, now),
  )
  const notice = eligible[0]
  if (!notice) {
    await query.commit()
    return false
  }

  await query(sql`/* enableCopyrightCaseObjectClaims */
    SET LOCAL app.copyright_case_purge_claim_objects = 'on'`)
  const pageSize = getCopyrightCasePurgePageSize()
  if (!(await runCopyrightCasePurge(query, notice, pageSize))) return false
  if (!(await isCopyrightEvidenceRetentionDeletionEnabled())) return false
  await query.commit()
  return true
}
