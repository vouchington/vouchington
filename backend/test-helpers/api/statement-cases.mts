import { v7 as uuidv7 } from 'uuid'
import { buildReportPageInfo } from '../../services/moderation-reports/pagination.mts'
import { reportCursorScope } from '../../services/moderation-reports/cursor.mts'
import { penaltyReviewPath } from './statement-queues.mts'
import { randomBytes } from 'node:crypto'
import { write } from '@data-stores/psql'
import { encodeDescendingCursorBefore } from '../modules/pagination/uuid-cursors.mts'
import sql from 'sql-template-strings'
import pgvector from 'pgvector/pg'
import { createTestExpiredTerritorialDecisionHistory } from '@voucha/test-helpers/copyright-expired-territorial-history'
import { recordEuDisputeSettlementReferral } from '../../services/copyright-notices/index.mts'
import { seedUnusedCopyrightGuestCapability } from '@voucha/test-helpers/copyright-operational-guest-capabilities'
import { confirmTestRepeatInfringerNotice } from '@voucha/test-helpers/services/copyright-notices/repeat-infringer'
import { insertTestHistoricalTerritorialComplaint } from '@voucha/test-helpers/copyright-territorial-historical-complaint'
import {
  createTestHistoricalEuDecisionWindow,
  insertTestTerritorialDecisionIntent,
} from '@voucha/test-helpers/copyright-territorial-historical-window'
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
  makeRandomEmbedding,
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
  const { postId: hostedPost, imageId } = await createHostedImagePost('public')
  const placement = await getTestPostImagePlacement(hostedPost, imageId)
  if (!placement) throw new Error('Missing copyright fixture placement')
  const notice = await createCopyrightNoticeAggregate({
    jurisdiction: 'us_dmca',
    receivedAt: new Date(),
    claimantUserId: user.id,
    claimantDisplayName: 'Test claimant',
    claimantContactCiphertext: `ciphertext-${suffix}`,
    workDescription: `Original photograph ${suffix}`,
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
  // An exact embedding match and limit=1 keep the global nearest-neighbor page local.
  const matching = await createHostedImagePost('public')
  await write(sql`/* seedBudgetSimilarityPair */
    UPDATE images SET gemini_embedding_2_embedding = ${pgvector.toSql(makeRandomEmbedding())},
      gemini_embedding_2_embedding_created_at = CURRENT_TIMESTAMP
    WHERE id = ANY(${[imageId, matching.imageId]}::uuid[])
  `)
  // Association search caps candidates before filtering on work_description.
  const after = encodeDescendingCursorBefore(notice.id, `copyright-notice-association:${suffix}`)
  const target = await readCopyrightNoticeTargetId(notice.id)
  const intake = await createParsedCopyrightEmailIntake()
  const flagger = await createTestCopyrightTrustedFlagger(staff, reviewer.id)
  const eu = await createTestHistoricalEuDecisionWindow({ requesterUserId: user.id })
  await seedUnusedCopyrightGuestCapability(notice.id)
  const confirmed = await confirmTestRepeatInfringerNotice(reviewer.id, staff)
  // Only a restrictive decision exposes poster targets. The notifier case is no-action.
  const restricted = await createTestExpiredTerritorialDecisionHistory('restrict')
  await write(sql`/* seedBudgetRestrictedReceipt */
    INSERT INTO copyright_territorial_notice_receipts (
      copyright_notice_id, jurisdiction, copyright_jurisdiction_policy_approval_id,
      requester_user_id, requester_identity_sha256, idempotency_key, request_sha256,
      hosted_use_url, grounds_ciphertext, notifier_email_ciphertext, has_good_faith_statement
    )
    SELECT ${restricted.noticeId}, jurisdiction, copyright_jurisdiction_policy_approval_id,
      ${user.id}, ${randomBytes(32)}, ${crypto.randomUUID()}, ${randomBytes(32)},
      'https://example.test/use', 'grounds', 'notifier@example.test', TRUE
    FROM copyright_territorial_notice_receipts WHERE copyright_notice_id = ${eu.noticeId}
  `)
  await insertTestTerritorialDecisionIntent({
    noticeId: restricted.noticeId,
    role: 'poster',
    userId: reviewer.id,
    state: 'sent',
    at: new Date(restricted.receivedAt.getTime() + 1_000),
  })
  await insertTestHistoricalTerritorialComplaint({
    noticeId: eu.noticeId,
    requesterUserId: user.id,
    idempotencyKey: suffix,
    receivedAt: new Date(eu.windowEndsAt.getTime() - 86_400_000),
  })
  await recordEuDisputeSettlementReferral(staff, eu.noticeId, {
    bodyName: 'Independent body',
    referredAt: new Date(),
    referredByParty: 'notifier',
    referredByUserId: user.id,
  })
  const euPath = `/api/v1/copyright-notices/${eu.noticeId}`
  const path = `/api/v1/copyright-notices/${notice.id}`
  return {
    matchingImageId: matching.imageId,
    paths: {
      '/api/v1/appeals/:id': `/api/v1/appeals/${appeal.id}`,
      '/api/v1/appeals/:id/resolution-drafts/:runId': `/api/v1/appeals/${appeal.id}/resolution-drafts/${appealRun}`,
      '/api/v1/disputes/:id': `/api/v1/disputes/${dispute}`,
      '/api/v1/posts/:postId/disputes': `/api/v1/posts/${postId}/disputes`,
      '/api/v1/reports/:id': `/api/v1/reports/${report}`,
      '/api/v1/reports/:id/judgements/:runId': `/api/v1/reports/${report}/judgements/${reportRun}`,
      '/api/v1/report-integrity/flags/:id': `/api/v1/report-integrity/flags/${flag}`,
      '/api/v1/report-integrity/penalties/review-due': await penaltyReviewPath(penalty),
      '/api/v1/report-integrity/penalties/:id': `/api/v1/report-integrity/penalties/${penalty}`,
      '/api/v1/copyright-email-intakes/:id': `/api/v1/copyright-email-intakes/${intake.id}`,
      '/api/v1/copyright-notices/:id': path,
      '/api/v1/copyright-notices/:id/participant': `${euPath}/participant`,
      '/api/v1/copyright-notices/:id/guest-capabilities': `${path}/guest-capabilities`,
      '/api/v1/copyright-notices/:id/repeat-infringer-accounts': `/api/v1/copyright-notices/${confirmed}/repeat-infringer-accounts`,
      '/api/v1/copyright-notices/:id/targets/:targetId/image-similarity-candidates': `${path}/targets/${target}/image-similarity-candidates?limit=1`,
      '/api/v1/copyright-notices/:id/territorial-claimants': `${euPath}/territorial-claimants`,
      '/api/v1/copyright-notices/:id/territorial-posters': `/api/v1/copyright-notices/${restricted.noticeId}/territorial-posters`,
      '/api/v1/copyright-notices/:id/territorial-complaints': `${euPath}/territorial-complaints`,
      '/api/v1/copyright-notices/:id/eu-dispute-settlements': `${euPath}/eu-dispute-settlements`,
      '/api/v1/copyright-notices/:id/eu-dispute-settlements/staff': `${euPath}/eu-dispute-settlements/staff`,
      '/api/v1/copyright-notices/association-targets': `/api/v1/copyright-notices/association-targets?q=${suffix}&after=${encodeURIComponent(after)}`,
      '/api/v1/copyright-notices/claimants/:claimantUserId/misuse-summary': `/api/v1/copyright-notices/claimants/${user.id}/misuse-summary`,
      '/api/v1/copyright-trusted-flaggers/:id': `/api/v1/copyright-trusted-flaggers/${flagger.id}`,
    },
  }
}
