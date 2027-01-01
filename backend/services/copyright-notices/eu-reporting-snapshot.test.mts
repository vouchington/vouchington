import { createTestUser } from '@voucha/test-helpers'
import { observeTestPostgresClientQueries } from '@voucha/test-helpers/postgres-query-pool-observer'
import { createTestTimedDsaReportAction } from '@voucha/test-helpers/dsa-report-timed-action'
import {
  readEuFactRecordedAt,
  readEuTransparencyReportMethod,
} from '@voucha/test-helpers/data-stores/psql/copyright-eu-reports'
import { useDsaTransparencyReports } from '@voucha/test-helpers/dsa-switches'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installTestMediaDeliveryEdge } from '@voucha/test-helpers/media-delivery-edge'
import { readDsaCopyrightNoticeFigures } from './eu-reporting-notices.mts'
import {
  compileEuCopyrightTransparencyReport,
  readEuCopyrightTransparencyFigures,
} from './eu-reporting.mts'

/** A unique period that ended at least three days ago, so the one-day grace has passed. */
function closedPeriod(): { start: Date; end: Date } {
  const offset = Number.parseInt(crypto.randomUUID().slice(0, 8), 16) % 3_600_000
  const start = new Date(Date.now() - 4 * 86_400_000 - offset)
  return { start, end: new Date(start.getTime() + 30_000) }
}

describe('closed EU report snapshot', () => {
  beforeEach(() => {
    installTestMediaDeliveryEdge()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  useDsaTransparencyReports()

  it('keeps global figures and method for the published period', async () => {
    const staff = await createTestUser({ extraRoles: ['moderator'] })
    const { start, end } = closedPeriod()
    const report = await compileEuCopyrightTransparencyReport(staff, start, end)
    const stored = await readEuTransparencyReportMethod(report.id)
    expect(stored?.method_snapshot).toMatchObject({
      scope: 'all_notices',
      eu_counts_jurisdiction: 'eu_dsa',
      counted_at: 'when Vouchington recorded the fact, from its UUIDv7 id',
      notice_export_jurisdictions: ['us_dmca', 'eu_dsa', 'uk'],
    })
    expect(stored?.figures_snapshot).toMatchObject({ receipt_count: 0, notices_received_count: 0 })
    expect(stored?.reported_at.getTime()).toBeGreaterThanOrEqual(
      stored?.period_ended_at.getTime() ?? Number.POSITIVE_INFINITY,
    )
    const again = await compileEuCopyrightTransparencyReport(staff, start, end)
    expect(again.id).toBe(report.id)
    const published = await readEuCopyrightTransparencyFigures(staff, start, end)
    expect(published.receipt_count).toBe(0)
  })

  it('rejects a period that ended less than a day ago', async () => {
    const staff = await createTestUser({ extraRoles: ['moderator'] })
    const end = new Date(Date.now() - 3_600_000)
    await expect(
      compileEuCopyrightTransparencyReport(staff, new Date(end.getTime() - 1_000), end),
    ).rejects.toMatchObject({ status: 422 })
  })

  it('counts a late fact when Vouchington recorded it and never changes a stored report', async () => {
    const staff = await createTestUser({ extraRoles: ['moderator'] })
    const { start, end } = closedPeriod()
    const report = await compileEuCopyrightTransparencyReport(staff, start, end)
    const noticeId = await createTestTimedDsaReportAction({
      receivedAt: new Date(start.getTime() + 1_000),
      imposedAt: new Date(start.getTime() + 2_000),
      completedAt: new Date(start.getTime() + 3_000),
    })
    const recordedAt = await readEuFactRecordedAt('notice', noticeId)
    const [arrival, recorded] = await Promise.all([
      readDsaCopyrightNoticeFigures(start, end, [noticeId]),
      readDsaCopyrightNoticeFigures(recordedAt, new Date(recordedAt.getTime() + 1), [noticeId]),
    ])
    expect(arrival.notices_received_count).toBe(0)
    expect(recorded.notices_received_count).toBe(1)
    const again = await compileEuCopyrightTransparencyReport(staff, start, end)
    expect(again.id).toBe(report.id)
    const published = await readEuCopyrightTransparencyFigures(staff, start, end)
    expect(published.notices_received_count).toBe(0)
  })

  it('publishes one immutable report for concurrent compilers of the same period', async () => {
    const staff = await createTestUser({ extraRoles: ['moderator'] })
    const { start, end } = closedPeriod()
    const reports = await Promise.all([
      compileEuCopyrightTransparencyReport(staff, start, end),
      compileEuCopyrightTransparencyReport(staff, start, end),
      compileEuCopyrightTransparencyReport(staff, start, end),
    ])
    expect(new Set(reports.map(report => report.id)).size).toBe(1)
  })

  it('sets REPEATABLE READ on BEGIN and runs all report reads inside that snapshot transaction', async () => {
    const staff = await createTestUser({ extraRoles: ['moderator'] })
    const { start, end } = closedPeriod()
    const observed = await observeTestPostgresClientQueries(() =>
      compileEuCopyrightTransparencyReport(staff, start, end),
    )
    const texts = observed.queries.map(query => query.text)
    expect(texts.some(text => /SET TRANSACTION ISOLATION LEVEL/i.test(text))).toBe(false)
    const beginIndex = texts.findIndex(text =>
      text.includes('BEGIN ISOLATION LEVEL REPEATABLE READ'),
    )
    const commitIndex = texts.findIndex(text => text.trimEnd().endsWith('COMMIT'))
    expect(beginIndex).toBeGreaterThanOrEqual(0)
    expect(commitIndex).toBeGreaterThan(beginIndex)
    const txTexts = texts.slice(beginIndex + 1, commitIndex)
    expect(txTexts.some(text => text.includes('readExistingEuCopyrightCounts'))).toBe(true)
    expect(txTexts.some(text => text.includes('readDsaCopyrightNoticeFigures'))).toBe(true)
    expect(txTexts.some(text => text.includes('readDsaCopyrightComplaintFigures'))).toBe(true)
    expect(txTexts.some(text => text.includes('compileEuCopyrightTransparencyReport'))).toBe(true)
  })
})
