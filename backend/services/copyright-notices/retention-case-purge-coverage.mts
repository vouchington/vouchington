import type { TransactionQuery } from '@data-stores/psql'
import {
  COPYRIGHT_CASE_GLOBAL_REPORT_FAMILIES,
  readCopyrightCaseGlobalReportCoveragePage,
} from './retention-case-purge-report-coverage.mts'
import {
  EU_REPORT_FACT_FAMILIES,
  readEuCopyrightReportCoveragePage,
} from './eu-report-coverage.mts'

export type CopyrightCaseCoverageCursor = { phaseIndex: number; afterId: string | null }

export async function verifyCopyrightCaseReportCoveragePage(
  query: TransactionQuery,
  noticeId: string,
  jurisdiction: string,
  cursor: CopyrightCaseCoverageCursor,
  pageSize: number,
): Promise<{ next: CopyrightCaseCoverageCursor | null; covered: boolean }> {
  const globalFamily = COPYRIGHT_CASE_GLOBAL_REPORT_FAMILIES[cursor.phaseIndex]
  const euIndex = cursor.phaseIndex - COPYRIGHT_CASE_GLOBAL_REPORT_FAMILIES.length
  const euFamily = EU_REPORT_FACT_FAMILIES[euIndex]
  if (!globalFamily && (!euFamily || jurisdiction !== 'eu_dsa'))
    return { next: null, covered: true }
  const page = globalFamily
    ? await readCopyrightCaseGlobalReportCoveragePage(
        query,
        noticeId,
        globalFamily,
        cursor.afterId,
        pageSize,
      )
    : await readEuCopyrightReportCoveragePage(query, noticeId, euFamily!, cursor.afterId, pageSize)
  if (!page.covered) return { next: cursor, covered: false }
  return {
    next: {
      phaseIndex: page.hasMore ? cursor.phaseIndex : cursor.phaseIndex + 1,
      afterId: page.hasMore ? page.nextId : null,
    },
    covered: true,
  }
}
