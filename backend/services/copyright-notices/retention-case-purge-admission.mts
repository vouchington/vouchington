import { read } from '@data-stores/psql'
import { psql } from '@queues/psql/queues'
import { enqueueCopyrightCasePurgeBatch } from '@queues/psql/enqueues/copyright-case-purge'
import sql from 'sql-template-strings'
import { retireCopyrightCaselessHistory } from './retention-caseless-history.mts'
import { COPYRIGHT_CASE_RETENTION_MONTHS } from './retention-case-purge-eligibility.mts'
import { isCopyrightEvidenceRetentionDeletionEnabled } from './config.mts'
import {
  getCopyrightCasePurgeMaxPending,
  getCopyrightCasePurgePageSize,
} from '@queues/psql/enqueues/ordering-config'
import type { CopyrightCasePurgeAdmissionData } from '../../queues/background/enqueues/notifications-domain.mts'

type CopyrightCasePurgeAdmissionCursor = NonNullable<CopyrightCasePurgeAdmissionData['after']>

/** One keyset page of due cases in index order; blockers are checked under the case worker's gates. */
export function copyrightCasePurgeAdmissionStatement(
  after: CopyrightCasePurgeAdmissionCursor | undefined,
  pageSize: number,
) {
  const cursor = after
    ? sql`AND (notice.jurisdiction, notice.last_legal_activity_at, notice.id) >
        (${after.jurisdiction}::copyright_jurisdictions,
          ${after.lastLegalActivityAt}::timestamptz, ${after.noticeId}::uuid)`
    : sql``
  return sql`/* admitCopyrightCasePurgePage */
    SELECT notice.id, notice.jurisdiction, notice.last_legal_activity_at
    FROM copyright_notices notice
    WHERE notice.jurisdiction IN ('us_dmca', 'eu_dsa', 'uk')
      AND notice.last_legal_activity_at <=
        ((transaction_timestamp() AT TIME ZONE 'UTC')
          - make_interval(months => ${COPYRIGHT_CASE_RETENTION_MONTHS})) AT TIME ZONE 'UTC' `.append(
    cursor,
  ).append(sql`
    ORDER BY notice.jurisdiction, notice.last_legal_activity_at, notice.id
    LIMIT ${pageSize}`)
}

/** Read each case with pending storage claims once, regardless of its object count. */
export function copyrightClaimRecoveryStatement(afterClaim: string | undefined, pageSize: number) {
  const claimCursor = afterClaim ? sql`AND case_purge_key > ${afterClaim}::uuid` : sql``
  return sql`/* admitCopyrightCaseObjectClaimRecovery */
    SELECT DISTINCT case_purge_key AS notice_id FROM copyright_notice_storage_objects
    WHERE case_purge_key IS NOT NULL `.append(claimCursor).append(sql`
    ORDER BY case_purge_key LIMIT ${pageSize}`)
}

/** One index-ordered admission page; blockers are checked under the case worker's legal gates. */
export async function admitCopyrightCasePurgePage(data: CopyrightCasePurgeAdmissionData): Promise<{
  hasMore: boolean
  next: CopyrightCasePurgeAdmissionData
  admitted: number
  stalled: boolean
}> {
  if (!(await isCopyrightEvidenceRetentionDeletionEnabled()))
    return { hasMore: false, next: data, admitted: 0, stalled: false }
  const counts = await psql.getJobCounts()
  const pageSize = getCopyrightCasePurgePageSize()
  const depth = (counts.waiting ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0)
  if (depth >= getCopyrightCasePurgeMaxPending())
    return { hasMore: true, next: data, admitted: 0, stalled: true }
  if (!data.after) {
    const { rows: claims } = await read<{ notice_id: string }>(
      copyrightClaimRecoveryStatement(data.claimsAfter, pageSize),
    )
    if (claims.length > 0) await enqueueCopyrightCasePurgeBatch(claims.map(row => row.notice_id))
    const lastClaim = claims.at(-1)
    if (lastClaim && claims.length === pageSize) {
      return {
        hasMore: true,
        next: { claimsAfter: lastClaim.notice_id },
        admitted: claims.length,
        stalled: false,
      }
    }
  }
  const after = data.after
  if (!after) await retireCopyrightCaselessHistory(pageSize)
  const { rows } = await read<{
    id: string
    jurisdiction: CopyrightCasePurgeAdmissionCursor['jurisdiction']
    last_legal_activity_at: Date
  }>(copyrightCasePurgeAdmissionStatement(after, pageSize))
  if (rows.length > 0) await enqueueCopyrightCasePurgeBatch(rows.map(row => row.id))
  const last = rows.at(-1)
  return {
    hasMore: rows.length === pageSize,
    next: last
      ? {
          ...data,
          after: {
            jurisdiction: last.jurisdiction,
            lastLegalActivityAt: last.last_legal_activity_at.toISOString(),
            noticeId: last.id,
          },
        }
      : data,
    admitted: rows.length,
    stalled: false,
  }
}
