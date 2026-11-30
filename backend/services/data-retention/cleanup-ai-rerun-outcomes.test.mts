import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestModerationAppeal,
  insertTestModerationReport,
  insertTestPost,
  insertTestPostReview,
  insertTestReviewDispute,
  insertTestTopic,
  getReviewDisputeRunStatus,
  insertTestReportJudgement,
  insertTestUserWarning,
  setTestReviewDisputeDraftRun,
  setTestReviewDisputeRequestedRun,
} from '@voucha/test-helpers'
import {
  getTestAppealResolutionRunStatus,
  getTestJudgementRunId,
  getTestReportJudgementRunStatus,
  attachTestJudgementToRun,
  insertTestAppealResolutionRunForRetention,
  setTestAppealDraftRun,
  setTestAppealRequestedRun,
  insertTestReviewDisputeResolutionRunForRetention,
  insertTestReportJudgementRunForRetention,
} from '@voucha/test-helpers/moderation-rerun-retention'
import { getAppealResolutionRunOutcome } from '../moderation-appeals/rerun-outcomes.mts'
import { runDataRetentionCleanup } from './cleanup.mts'

describe('durable AI rerun retention', () => {
  it('deletes only selected old report runs in bounded pages, including active admissions', async () => {
    const now = new Date()
    const old = new Date(now.getTime() - 100 * 86_400_000)
    const recent = new Date(now.getTime() - 10 * 86_400_000)
    const reporter = await createTestUser()
    const postId = await insertTestPost({
      title: `Rerun retention ${crypto.randomUUID()}`,
      slug: `rerun-retention-${crypto.randomUUID()}`,
      createdById: reporter.id,
      markdown: 'Synthetic moderation report target',
      postType: 'review',
      clearanceStatus: 'in_review',
    })
    const reportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: postId,
    })
    const selectedActive = await insertTestReportJudgementRunForRetention(reportId, old, 'active')
    const selectedSucceeded = await insertTestReportJudgementRunForRetention(
      reportId,
      old,
      'succeeded',
    )
    const judgementId = await insertTestReportJudgement({
      entityType: 'post',
      entityId: postId,
      triggeringReportId: reportId,
    })
    await attachTestJudgementToRun(judgementId, selectedSucceeded)
    const excludedOld = await insertTestReportJudgementRunForRetention(reportId, old, 'expired')
    const selectedRecent = await insertTestReportJudgementRunForRetention(
      reportId,
      recent,
      'active',
    )
    const options = {
      families: ['reportJudgementRuns'] as const,
      reportJudgementRuns: {
        now,
        runIds: [selectedActive, selectedSucceeded, selectedRecent],
      },
    }

    const first = await runDataRetentionCleanup({ batchSize: 1, maxBatches: 1 }, options)
    expect(first.reportJudgementRuns).toEqual({ deleted: 1, hasMore: true })
    const second = await runDataRetentionCleanup({ batchSize: 1, maxBatches: 1 }, options)
    expect(second.reportJudgementRuns.deleted).toBe(1)
    expect(await getTestReportJudgementRunStatus(selectedActive)).toBeNull()
    expect(await getTestReportJudgementRunStatus(selectedSucceeded)).toBeNull()
    expect(await getTestJudgementRunId(judgementId)).toBeNull()
    expect(await getTestReportJudgementRunStatus(excludedOld)).toBe('expired')
    expect(await getTestReportJudgementRunStatus(selectedRecent)).toBe('active')
  })

  it('deletes only selected old appeal runs and preserves an equally eligible excluded run', async () => {
    const now = new Date()
    const old = new Date(now.getTime() - 100 * 86_400_000)
    const recent = new Date(now.getTime() - 10 * 86_400_000)
    const appellant = await createTestUser()
    const warning = await insertTestUserWarning({ userId: appellant.id, issuedById: appellant.id })
    const appeal = await insertTestModerationAppeal({
      appellantId: appellant.id,
      userWarningId: warning.id,
    })
    const selectedSucceeded = await insertTestAppealResolutionRunForRetention(
      appeal.id,
      old,
      'succeeded',
    )
    const excludedOld = await insertTestAppealResolutionRunForRetention(appeal.id, old, 'failed')
    const selectedRecent = await insertTestAppealResolutionRunForRetention(
      appeal.id,
      recent,
      'active',
    )
    const oldActive = await insertTestAppealResolutionRunForRetention(appeal.id, old, 'active')
    const oldSavedDraft = await insertTestAppealResolutionRunForRetention(
      appeal.id,
      old,
      'succeeded',
    )
    await setTestAppealDraftRun(appeal.id, oldSavedDraft)
    const otherWarning = await insertTestUserWarning({
      userId: appellant.id,
      issuedById: appellant.id,
    })
    const otherAppeal = await insertTestModerationAppeal({
      appellantId: appellant.id,
      userWarningId: otherWarning.id,
    })
    const oldLatestFailed = await insertTestAppealResolutionRunForRetention(
      otherAppeal.id,
      old,
      'failed',
    )
    await setTestAppealRequestedRun(otherAppeal.id, oldLatestFailed)
    const result = await runDataRetentionCleanup(
      { batchSize: 10, maxBatches: 1 },
      {
        families: ['appealResolutionRuns'],
        appealResolutionRuns: {
          now,
          runIds: [selectedSucceeded, selectedRecent, oldActive, oldSavedDraft, oldLatestFailed],
        },
      },
    )

    expect(result.appealResolutionRuns.deleted).toBe(1)
    expect(await getTestAppealResolutionRunStatus(selectedSucceeded)).toBeNull()
    expect(await getTestAppealResolutionRunStatus(excludedOld)).toBe('failed')
    expect(await getTestAppealResolutionRunStatus(selectedRecent)).toBe('active')
    expect(await getTestAppealResolutionRunStatus(oldActive)).toBe('active')
    // The saved-run fixture has no corresponding draft audit event.
    expect(await getAppealResolutionRunOutcome(appeal.id, oldSavedDraft)).toEqual({
      run_id: oldSavedDraft,
      status: 'succeeded',
      ai_drafted_at: old.toISOString(),
      latest_lifecycle_change_id: expect.any(String),
    })
    expect(await getTestAppealResolutionRunStatus(oldLatestFailed)).toBe('failed')
  })

  it('deletes only terminal dispute runs older than the window and never an active run', async () => {
    const now = new Date()
    const old = new Date(now.getTime() - 100 * 86_400_000)
    const recent = new Date(now.getTime() - 10 * 86_400_000)
    const user = await createTestUser()
    const topicId = await insertTestTopic({
      name: `Retention Topic ${crypto.randomUUID()}`,
      slug: `retention-topic-${crypto.randomUUID().slice(0, 8)}`,
      createdById: user.id,
    })
    const postId = await insertTestPost({
      title: `Dispute retention ${crypto.randomUUID()}`,
      slug: `dispute-retention-${crypto.randomUUID()}`,
      createdById: user.id,
      markdown: 'Synthetic review',
      postType: 'review',
    })
    await insertTestPostReview(postId, topicId, 1)
    const disputeId = await insertTestReviewDispute({
      postId,
      topicId,
      disputantUserId: user.id,
    })
    const oldSucceeded = await insertTestReviewDisputeResolutionRunForRetention(
      disputeId,
      old,
      'succeeded',
    )
    const oldFailed = await insertTestReviewDisputeResolutionRunForRetention(
      disputeId,
      old,
      'failed',
    )
    const oldExpired = await insertTestReviewDisputeResolutionRunForRetention(
      disputeId,
      old,
      'expired',
    )
    const recentSucceeded = await insertTestReviewDisputeResolutionRunForRetention(
      disputeId,
      recent,
      'succeeded',
    )
    const oldActive = await insertTestReviewDisputeResolutionRunForRetention(
      disputeId,
      old,
      'active',
    )
    const oldSavedDraft = await insertTestReviewDisputeResolutionRunForRetention(
      disputeId,
      old,
      'succeeded',
    )
    await setTestReviewDisputeDraftRun(disputeId, oldSavedDraft)
    const otherUser = await createTestUser()
    const otherDisputeId = await insertTestReviewDispute({
      postId,
      topicId,
      disputantUserId: otherUser.id,
    })
    const oldLatestFailed = await insertTestReviewDisputeResolutionRunForRetention(
      otherDisputeId,
      old,
      'failed',
    )
    await setTestReviewDisputeRequestedRun(otherDisputeId, oldLatestFailed)

    const result = await runDataRetentionCleanup(
      { batchSize: 10, maxBatches: 1 },
      {
        families: ['reviewDisputeResolutionRuns'],
        reviewDisputeResolutionRuns: {
          now,
          runIds: [
            oldSucceeded,
            oldFailed,
            oldExpired,
            recentSucceeded,
            oldActive,
            oldSavedDraft,
            oldLatestFailed,
          ],
        },
      },
    )

    expect(result.reviewDisputeResolutionRuns.deleted).toBe(3)
    expect(await getReviewDisputeRunStatus(oldSucceeded)).toBeNull()
    expect(await getReviewDisputeRunStatus(oldFailed)).toBeNull()
    expect(await getReviewDisputeRunStatus(oldExpired)).toBeNull()
    expect(await getReviewDisputeRunStatus(recentSucceeded)).toBe('succeeded')
    expect(await getReviewDisputeRunStatus(oldActive)).toBe('active')
    expect(await getReviewDisputeRunStatus(oldSavedDraft)).toBe('succeeded')
    expect(await getReviewDisputeRunStatus(oldLatestFailed)).toBe('failed')
  })
})
