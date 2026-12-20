import type { TransactionQuery } from '@data-stores/psql'
import {
  type CopyrightCaseCoverageCursor,
  verifyCopyrightCaseReportCoveragePage,
} from './retention-case-purge-coverage.mts'
import {
  COPYRIGHT_CASE_POINTER_PHASE_COUNT,
  cutCopyrightCasePointerPage,
} from './retention-case-purge-pointers.mts'
import type { Frame } from './retention-case-purge-child-path.mts'
import {
  COPYRIGHT_CASE_CHILD_PHASE_COUNT,
  deleteCopyrightCaseChildPage,
  verifyCopyrightCaseChildPage,
} from './retention-case-purge-children.mts'
import { deleteCopyrightCaseFinalTail } from './retention-case-purge-final.mts'
import { deleteCopyrightCaseEmailThreadLinkPage } from './retention-case-purge-email-links.mts'
import { COPYRIGHT_CASE_EMAIL_LINK_PHASE_INDEX } from './retention-case-purge-order.mts'
import { claimCopyrightCaseObjects } from './retention-case-purge-objects.mts'

type EligibleNotice = { id: string; jurisdiction: string; last_legal_activity_at: Date }

async function verifyAllChildPages(
  query: TransactionQuery,
  noticeId: string,
  pageSize: number,
): Promise<boolean> {
  let phaseIndex = 0
  let childFrames: Frame[] | undefined
  while (phaseIndex < COPYRIGHT_CASE_CHILD_PHASE_COUNT) {
    // oxlint-disable no-await-in-loop -- Next child page must advance from the prior bounded cursor.
    // no-mistakes-disable-next-line query-reached-per-item: Each step scans one bounded FK-ordered child batch inside the locked purge transaction.
    const page = await verifyCopyrightCaseChildPage(
      query,
      noticeId,
      phaseIndex,
      childFrames,
      pageSize,
    )
    // oxlint-enable no-await-in-loop
    if (page.blocked) return false
    phaseIndex = page.nextPhaseIndex
    childFrames = page.childFrames
  }
  return true
}

async function verifyAllReportCoveragePages(
  query: TransactionQuery,
  noticeId: string,
  jurisdiction: string,
  pageSize: number,
): Promise<boolean> {
  let cursor: CopyrightCaseCoverageCursor | null = { phaseIndex: 0, afterId: null }
  while (cursor) {
    // oxlint-disable no-await-in-loop -- Coverage check advances sequentially by bounded report cursor.
    // no-mistakes-disable-next-line query-reached-per-item: Each step scans one bounded report-coverage batch inside the locked purge transaction.
    const page = await verifyCopyrightCaseReportCoveragePage(
      query,
      noticeId,
      jurisdiction,
      cursor,
      pageSize,
    )
    // oxlint-enable no-await-in-loop
    if (!page.covered) return false
    cursor = page.next
  }
  return true
}

async function cutAllPointerPages(
  query: TransactionQuery,
  noticeId: string,
  pageSize: number,
): Promise<void> {
  let phaseIndex = 0
  let afterId: string | null = null
  while (phaseIndex < COPYRIGHT_CASE_POINTER_PHASE_COUNT) {
    // no-mistakes-disable-next-line query-reached-per-item: Each step clears one bounded pointer batch inside the locked purge transaction.
    const page = await cutCopyrightCasePointerPage(query, noticeId, phaseIndex, pageSize, afterId) // oxlint-disable-line no-await-in-loop -- Next pointer batch must see prior cuts in the same transaction.
    phaseIndex = page.nextPhaseIndex
    afterId = page.nextAfterId
  }
}

async function deleteAllChildPages(
  query: TransactionQuery,
  noticeId: string,
  pageSize: number,
  detached: Set<string>,
): Promise<void> {
  let phaseIndex = 0
  let childFrames: Frame[] | undefined
  while (phaseIndex < COPYRIGHT_CASE_CHILD_PHASE_COUNT) {
    if (phaseIndex === COPYRIGHT_CASE_EMAIL_LINK_PHASE_INDEX) {
      // no-mistakes-disable-next-line query-reached-per-item: Each step clears one bounded thread-link batch inside the locked purge transaction.
      const deleted = await deleteCopyrightCaseEmailThreadLinkPage(query, noticeId, detached) // oxlint-disable-line no-await-in-loop -- Thread-link cleanup drains before subsequent child batches.
      if (!deleted) phaseIndex += 1
      childFrames = undefined
      continue
    }
    // oxlint-disable no-await-in-loop -- Next child batch must see the prior deletion under the same locks.
    // no-mistakes-disable-next-line query-reached-per-item: Each step deletes one bounded FK-ordered child batch inside the locked purge transaction.
    const page = await deleteCopyrightCaseChildPage(
      query,
      noticeId,
      phaseIndex,
      childFrames,
      pageSize,
      detached,
    )
    // oxlint-enable no-await-in-loop
    phaseIndex = page.nextPhaseIndex
    childFrames = page.childFrames
  }
}

async function clearAndDeleteCaseChildren(
  query: TransactionQuery,
  noticeId: string,
  pageSize: number,
  detached: Set<string>,
): Promise<void> {
  await cutAllPointerPages(query, noticeId, pageSize)
  await deleteAllChildPages(query, noticeId, pageSize, detached)
}

/** Verify blockers and coverage, cut FK cycles, delete children, and delete the notice root in one transaction. */
export async function runCopyrightCasePurge(
  query: TransactionQuery,
  notice: EligibleNotice,
  pageSize: number,
): Promise<boolean> {
  if (!(await verifyAllChildPages(query, notice.id, pageSize))) return false
  if (!(await verifyAllReportCoveragePages(query, notice.id, notice.jurisdiction, pageSize)))
    return false
  const detached = new Set<string>()
  // ast-grep-ignore: no-three-sequential-awaits -- Finish child pages before the tail and include its initial intake before taking any object lock.
  await clearAndDeleteCaseChildren(query, notice.id, pageSize, detached)
  await deleteCopyrightCaseFinalTail(query, notice.id, detached)
  await claimCopyrightCaseObjects(query, notice.id, detached, pageSize)
  return true
}
