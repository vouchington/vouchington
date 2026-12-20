import { v7 as uuidv7 } from 'uuid'
import { buildReportPageInfo } from '../../services/moderation-reports/pagination.mts'
import { reportCursorScope } from '../../services/moderation-reports/cursor.mts'
import { penaltyReviewPath } from './statement-queues.mts'
import { copyrightPaths } from './statement-copyright.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import {
  createTestUser,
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

// The shared staff queue can include system user reports that trigger ban-evasion queries.
// Start immediately before our post report in UUID order so only it is enriched.
export function staffReportPage() {
  const prefix = uuidv7().slice(0, -1)
  const sort = 'created_at_asc'
  const { end_cursor } = buildReportPageInfo([{ id: `${prefix}0` }], true, false, {
    sort,
    status: 'pending',
    scope: reportCursorScope('staff', null),
  })
  return { id: `${prefix}1`, url: `/api/v1/reports?sort=${sort}&limit=1&after=${end_cursor}` }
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
      '/api/v1/report-integrity/penalties/review-due': await penaltyReviewPath(penalty),
      '/api/v1/report-integrity/penalties/:id': `/api/v1/report-integrity/penalties/${penalty}`,
    },
  }
}
