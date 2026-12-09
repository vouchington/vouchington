import { randomInt } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { acquireReportPaginationTestLock } from '@voucha/test-helpers/report-pagination-lock'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createTestUsersDirect,
  insertTestModerationReport,
  insertTestModerationReportsForTarget,
  insertTestPost,
  insertTestReportJudgement,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { buildReportPageInfo } from '@services/moderation-reports'
import { reportCursorScope } from '@services/moderation-reports/cursor'

/** A staff most_reported cursor at owned report `id`, whose current report count is `reportCount`. */
function mostReportedCursor(id: string, reportCount: number): string {
  const cursor = buildReportPageInfo([{ id, cursor_report_count: reportCount }], false, false, {
    sort: 'most_reported',
    status: 'pending',
    scope: reportCursorScope('staff', null),
  }).start_cursor
  if (cursor === null) throw new Error('expected a report cursor')
  return cursor
}

describe('GET /api/v1/reports severity sort', () => {
  let releaseLock: () => Promise<void>
  beforeAll(async () => {
    const lock = await acquireReportPaginationTestLock()
    releaseLock = () => lock.release()
  })
  let user: PrivateUser
  let adminUser: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
    adminUser = await createTestUser({ administrator: true })
  })
  afterAll(() => releaseLock())

  it('returns report_count and supports most_reported sorting for admin requests', async () => {
    // An injected historical namespace makes this test's report ids the first ids of their
    // report-count buckets, and cursors on owned reports start each read there, so no read
    // walks the dirty shared queue that other tests fill.
    const createdAt = new Date(Date.UTC(1973, 0, 1) + randomInt(31_536_000_000))
    const targetPostId = await insertTestPost({
      createdById: user.id,
      slug: `report-route-count-${crypto.randomUUID().slice(0, 8)}`,
      title: `Report Route Count ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'body',
    })
    const otherPostId = await insertTestPost({
      createdById: user.id,
      slug: `report-route-count-other-${crypto.randomUUID().slice(0, 8)}`,
      title: `Report Route Count Other ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'body',
    })
    const reporters = await createTestUsersDirect(5)
    const [targetIds, otherIds] = await Promise.all([
      insertTestModerationReportsForTarget({
        reporterUserIds: reporters.slice(0, 3).map(reporter => reporter.id),
        entityType: 'post',
        entityId: targetPostId,
        createdAt,
      }),
      insertTestModerationReportsForTarget({
        reporterUserIds: reporters.slice(3).map(reporter => reporter.id),
        entityType: 'post',
        entityId: otherPostId,
        createdAt: new Date(createdAt.getTime() + 1),
      }),
    ])
    const request = createRequest()
    await request.authenticateAs(adminUser)
    const page = async (query: { after: string } | { before: string }, limit = 2) => {
      const response = await request
        .get('/api/v1/reports')
        .query({ sort: 'most_reported', limit, ...query })
        .expect(200)
      return response.body as {
        results: Array<Record<string, unknown>>
        page_info: { start_cursor: string | null; end_cursor: string | null }
      }
    }
    const counts = (rows: Array<Record<string, unknown>>) => rows.map(row => row.report_count)

    // Pages smaller than the target's three reports carry its count across a page boundary.
    const leading = await page({ before: mostReportedCursor(targetIds[1]!, 3) }, 1)
    const trailing = await page({ after: leading.page_info.start_cursor! })
    const targetRows = [...leading.results, ...trailing.results]
    expect(targetRows.map(report => report.id)).toEqual(targetIds)
    expect(targetRows.every(report => report.entity_id === targetPostId)).toBe(true)
    expect(counts(targetRows)).toEqual([3, 3, 3])
    expect(targetRows[0]).not.toHaveProperty('cursor_report_count')
    expect(targetRows[0]).not.toHaveProperty('cursor_severity_rank')

    // Most reported first, on both sides of each owned bucket: rows before the other post never
    // have fewer reports, and rows after the target never have more.
    const otherRows = (await page({ before: mostReportedCursor(otherIds[1]!, 2) }, 1)).results
    expect(otherRows).toMatchObject([{ id: otherIds[0], entity_id: otherPostId, report_count: 2 }])
    const beforeOther = await page({ before: mostReportedCursor(otherIds[0]!, 2) })
    expect(counts(beforeOther.results).every(count => (count as number) >= 2)).toBe(true)
    const afterTarget = await page({ after: mostReportedCursor(targetIds[2]!, 3) })
    expect(counts(afterTarget.results).every(count => (count as number) <= 3)).toBe(true)
  })

  it('supports severity sorting for admin requests', async () => {
    const warnPostId = await insertTestPost({
      createdById: user.id,
      slug: `report-route-severity-warn-${crypto.randomUUID().slice(0, 8)}`,
      title: `Report Route Severity Warn ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'body',
    })
    const escalatePostId = await insertTestPost({
      createdById: user.id,
      slug: `report-route-severity-escalate-${crypto.randomUUID().slice(0, 8)}`,
      title: `Report Route Severity Escalate ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'body',
    })
    const [warnReporter, escalateReporter] = await Promise.all([createTestUser(), createTestUser()])
    await insertTestModerationReport({
      reporterUserId: warnReporter!.id,
      entityType: 'post',
      entityId: warnPostId,
    })
    const escalateReportId = await insertTestModerationReport({
      reporterUserId: escalateReporter!.id,
      entityType: 'post',
      entityId: escalatePostId,
    })
    const removeReporters = await createTestUsersDirect(24)
    await insertTestModerationReportsForTarget({
      reporterUserIds: removeReporters.map(reporter => reporter.id),
      entityType: 'post',
      entityId: warnPostId,
    })
    await insertTestReportJudgement({
      entityType: 'post',
      entityId: warnPostId,
      recommendedAction: 'remove',
    })
    await insertTestReportJudgement({
      entityType: 'post',
      entityId: escalatePostId,
      recommendedAction: 'escalate',
    })
    const request = createRequest()
    await request.authenticateAs(adminUser)
    const response = await request.get('/api/v1/reports?sort=severity&limit=1000').expect(200)
    const reports = response.body.results as Array<{ id: string }>
    expect(reports.findIndex(report => report.id === escalateReportId)).toBeGreaterThanOrEqual(0)
  })
})
