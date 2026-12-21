import { createTestUser } from './statement-actor.mts'
import { v7 as uuidv7 } from 'uuid'
import { buildReportPageInfo } from '../../services/moderation-reports/pagination.mts'
import { reportCursorScope } from '../../services/moderation-reports/cursor.mts'
import { copyrightPaths } from './statement-copyright.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import {
  insertTestModerationAppeal,
  insertTestModerationReport,
  insertTestPost,
  insertTestPostReview,
  insertTestReviewDispute,
  insertTestTopic,
  insertTestUserWarning,
} from '@voucha/test-helpers'
import {
  insertTestAppealResolutionRunForRetention,
  insertTestReportJudgementRunForRetention,
} from '@voucha/test-helpers/moderation-rerun-retention'
import {
  insertTestReportAbusePenalty,
  insertTestReportIntegrityFlag,
} from '@voucha/test-helpers/entities/report-integrity'

// Each distinct post has one pending report and no judgement. At that severity
// and count, consecutive UUIDs leave no room for unrelated system user reports.
export function staffReportPage() {
  const prefix = uuidv7().slice(0, -1)
  const ids = [1, 2, 3].map(n => `${prefix}${n}`)
  const anchor = `${prefix}0`
  const scope = reportCursorScope('staff', null)
  const ascending = buildReportPageInfo([{ id: anchor }], true, false, {
    sort: 'created_at_asc',
    status: 'pending',
    scope,
  })
  const severity = buildReportPageInfo(
    [{ id: anchor, cursor_severity_rank: 0, cursor_report_count: 1 }],
    true,
    false,
    { sort: 'severity', status: 'pending', scope },
  )
  return {
    anchor,
    ids,
    url: `/api/v1/reports?sort=created_at_asc&limit=${ids.length}&after=${ascending.end_cursor}`,
    defaultUrl: `/api/v1/reports?limit=${ids.length}&after=${severity.end_cursor}`,
  }
}

export async function seedStaffReports(reporterUserId: string, ids: readonly string[]) {
  const author = await createTestUser()
  for (const id of ids) {
    const entityId = await insertTestPost({
      title: 'Reported post',
      slug: `reported-${id}`,
      createdById: author.id,
      markdown: 'Reported content.',
    })
    await insertTestModerationReport({ id, reporterUserId, entityType: 'post', entityId })
  }
}

export async function casePaths(user: PrivateUser, reportId?: string) {
  const staff = await createTestUser({ administrator: true })
  const reviewer = await createTestUser()
  const warning = await insertTestUserWarning({
    userId: user.id,
    issuedById: staff.id,
    reason: 'Test warning',
    publicMessage: 'Review the community rules.',
  })
  const appeal = await insertTestModerationAppeal({
    appellantId: user.id,
    userWarningId: warning.id,
  })
  const appealRun = await insertTestAppealResolutionRunForRetention(appeal.id, new Date(), 'active')
  const suffix = crypto.randomUUID()
  const topicId = await insertTestTopic({
    name: `Disputed topic ${suffix}`,
    slug: `disputed-${suffix}`,
    createdById: user.id,
  })
  const postId = await insertTestPost({
    title: `Review ${suffix}`,
    slug: `review-${suffix}`,
    createdById: reviewer.id,
    markdown: 'A disputed review.',
    postType: 'review',
  })
  await insertTestPostReview(postId, topicId, 1)
  const dispute = await insertTestReviewDispute({ postId, topicId, disputantUserId: user.id })
  const report = await insertTestModerationReport({
    id: reportId,
    reporterUserId: user.id,
    entityType: 'post',
    entityId: postId,
  })
  const reportRun = await insertTestReportJudgementRunForRetention(report, new Date(), 'active')
  const flag = await insertTestReportIntegrityFlag({ postId })
  const penalty = await insertTestReportAbusePenalty({
    userId: reviewer.id,
    createdById: staff.id,
    sourceFlagId: flag,
  })
  const copyright = await copyrightPaths(user, staff, reviewer.id)
  return {
    penaltyId: penalty,
    matchingImageId: copyright.matchingImageId,
    paths: {
      ...copyright.paths,
      '/api/v1/appeals/:id': `/api/v1/appeals/${appeal.id}`,
      '/api/v1/appeals/:id/resolution-drafts/:runId': `/api/v1/appeals/${appeal.id}/resolution-drafts/${appealRun}`,
      '/api/v1/disputes/:id': `/api/v1/disputes/${dispute}`,
      '/api/v1/posts/:postId/disputes': `/api/v1/posts/${postId}/disputes`,
      '/api/v1/reports/:id': `/api/v1/reports/${report}`,
      '/api/v1/reports/:id/judgements/:runId': `/api/v1/reports/${report}/judgements/${reportRun}`,
      '/api/v1/report-integrity/flags/:id': `/api/v1/report-integrity/flags/${flag}`,
      '/api/v1/report-integrity/penalties/:id': `/api/v1/report-integrity/penalties/${penalty}`,
    },
  }
}
