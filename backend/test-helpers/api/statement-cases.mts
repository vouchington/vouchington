import { v7 as uuidv7 } from 'uuid'
import { buildReportPageInfo } from '../../services/moderation-reports/pagination.mts'
import { reportCursorScope } from '../../services/moderation-reports/cursor.mts'
import { createTestHistoricalEuDecisionWindow } from '@voucha/test-helpers/copyright-territorial-historical-window'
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
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { createTestCopyrightTrustedFlagger } from '@voucha/test-helpers/copyright-trusted-flaggers'
import { readCopyrightNoticeTargetId } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { getTestPostImagePlacement } from '@voucha/test-helpers/entities/post-images'
import { createHostedImagePost } from '@voucha/test-helpers/services/copyright-notices/hosted-post-audience'
import { createCopyrightNoticeAggregate } from '@voucha/test-helpers/services/copyright-notices/create-notice-aggregate'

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

export async function casePaths(
  user: PrivateUser,
  reportId?: string,
): Promise<Record<string, string>> {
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
  const { postId: hostedPost, imageId } = await createHostedImagePost('public')
  const placement = await getTestPostImagePlacement(hostedPost, imageId)
  if (!placement) throw new Error('Missing copyright fixture placement')
  const notice = await createCopyrightNoticeAggregate({
    jurisdiction: 'us_dmca',
    receivedAt: new Date(),
    claimantUserId: user.id,
    claimantDisplayName: 'Test claimant',
    claimantContactCiphertext: `ciphertext-${suffix}`,
    workDescription: 'Original photograph',
    policyVersion: 'test-v1',
    initialSubmission: {
      kind: 'notice',
      sourceKind: 'signed_in_form',
      bodyCiphertext: `body-${suffix}`,
    },
    targets: [
      {
        placementId: placement.placement_id,
        placementRevision: placement.placement_revision,
        imageId,
        bindingFamily: 'post',
        hostedUseUrl: `https://example.test/${suffix}`,
      },
    ],
  })
  const target = await readCopyrightNoticeTargetId(notice.id)
  const intake = await createParsedCopyrightEmailIntake()
  const flagger = await createTestCopyrightTrustedFlagger(staff, reviewer.id)
  const eu = await createTestHistoricalEuDecisionWindow({ requesterUserId: user.id })
  const euPath = `/api/v1/copyright-notices/${eu.noticeId}`
  const path = `/api/v1/copyright-notices/${notice.id}`
  return {
    '/api/v1/appeals/:id': `/api/v1/appeals/${appeal.id}`,
    '/api/v1/appeals/:id/resolution-drafts/:runId': `/api/v1/appeals/${appeal.id}/resolution-drafts/${appealRun}`,
    '/api/v1/disputes/:id': `/api/v1/disputes/${dispute}`,
    '/api/v1/posts/:postId/disputes': `/api/v1/posts/${postId}/disputes`,
    '/api/v1/reports/:id': `/api/v1/reports/${report}`,
    '/api/v1/reports/:id/judgements/:runId': `/api/v1/reports/${report}/judgements/${reportRun}`,
    '/api/v1/report-integrity/flags/:id': `/api/v1/report-integrity/flags/${flag}`,
    '/api/v1/report-integrity/penalties/:id': `/api/v1/report-integrity/penalties/${penalty}`,
    '/api/v1/copyright-email-intakes/:id': `/api/v1/copyright-email-intakes/${intake.id}`,
    '/api/v1/copyright-notices/:id': path,
    '/api/v1/copyright-notices/:id/participant': `${euPath}/participant`,
    '/api/v1/copyright-notices/:id/guest-capabilities': `${path}/guest-capabilities`,
    '/api/v1/copyright-notices/:id/repeat-infringer-accounts': `${path}/repeat-infringer-accounts`,
    '/api/v1/copyright-notices/:id/targets/:targetId/image-similarity-candidates': `${path}/targets/${target}/image-similarity-candidates`,
    '/api/v1/copyright-notices/:id/territorial-claimants': `${euPath}/territorial-claimants`,
    '/api/v1/copyright-notices/:id/territorial-posters': `${euPath}/territorial-posters`,
    '/api/v1/copyright-notices/:id/territorial-complaints': `${euPath}/territorial-complaints`,
    '/api/v1/copyright-notices/:id/eu-dispute-settlements': `${euPath}/eu-dispute-settlements`,
    '/api/v1/copyright-notices/:id/eu-dispute-settlements/staff': `${euPath}/eu-dispute-settlements/staff`,
    '/api/v1/copyright-notices/association-targets': `/api/v1/copyright-notices/association-targets?q=${notice.id}`,
    '/api/v1/copyright-notices/claimants/:claimantUserId/misuse-summary': `/api/v1/copyright-notices/claimants/${user.id}/misuse-summary`,
    '/api/v1/copyright-trusted-flaggers/:id': `/api/v1/copyright-trusted-flaggers/${flagger.id}`,
  }
}
