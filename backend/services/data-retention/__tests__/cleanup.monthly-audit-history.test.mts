import { randomInt, randomUUID } from 'node:crypto'
import { resolveCopyrightLegalHold } from '@services/copyright-notices'
import { readCopyrightNoticeTargetIds } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { insertAssessedCopyrightLegalHold } from '@voucha/test-helpers/data-stores/psql/copyright-review-target'
import {
  createTestMembership,
  createTestUser,
  insertTestPost,
  insertTestPostReview,
  insertTestTopic,
} from '@voucha/test-helpers'
import { insertTestRefundSourceBoundaryChange } from '@voucha/test-helpers/entities/membership-source-rebinding'
import { resolveTestRetentionDispute } from '@voucha/test-helpers/entities/moderation-retention'
import { insertTestReviewDispute } from '@voucha/test-helpers/entities/review-disputes'
import { readTestReviewDisputeHistory } from '@voucha/test-helpers/entities/review-dispute-history-retention'
import {
  runRetentionWithPendingCopyrightHoldForTest,
  runRetentionWithPendingHoldForTest,
} from '@voucha/test-helpers/preservation-hold-retention-race'
import { createCopyrightDisputeFixture } from '@voucha/test-helpers/copyright-dispute-retention-fixture'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  positionHistoryCursorForTest,
  readRemainingHistoryIds,
  restoreHistoryCursorForTest,
  snapshotHistoryCursorForTest,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { describe, expect, it, onTestFinished } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'
import { dataRetentionConfig } from '../config.mts'

describe('monthly audit history retention', () => {
  it('expires membership changes at the fiscal boundary and preserves held members', async () => {
    const kind = 'membership_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const year = randomInt(3000, 9000)
    const boundary = new Date(Date.UTC(year, 0, 1))
    const old = new Date(boundary.getTime() - 1)
    const member = await createTestMembership({ user_id: (await createTestUser()).id })
    const held = await createTestMembership({ user_id: (await createTestUser()).id })
    const placer = await createTestUser({ administrator: true })
    const [expired, current, preserved] = await Promise.all([
      insertTestRefundSourceBoundaryChange({
        userId: member.user_id,
        sourceId: member.membership_source_id,
        at: old,
      }),
      insertTestRefundSourceBoundaryChange({
        userId: member.user_id,
        sourceId: member.membership_source_id,
        at: boundary,
      }),
      insertTestRefundSourceBoundaryChange({
        userId: held.user_id,
        sourceId: held.membership_source_id,
        at: old,
      }),
    ])
    ids.push(expired.targetId, current.targetId, preserved.targetId)
    await runRetentionWithPendingHoldForTest(
      placer,
      held.user_id,
      'deleteExpiredMembershipChanges',
      preserved.targetId,
      () =>
        runDataRetentionCleanup(
          { batchSize: 1, maxBatches: 3 },
          {
            families: ['histories'],
            histories: {
              kinds: [kind],
              now: new Date(Date.UTC(year + 7, 0, 1)),
              lowerBoundDate: old,
              upperBoundDate: new Date(boundary.getTime() + 1),
            },
          },
        ),
    )
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([preserved.targetId, current.targetId])
  })

  it('admits a broader fiscal cutoff after an earlier pass completes in the new month', async () => {
    const kind = 'membership_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const prior = await snapshotHistoryCursorForTest(kind)
    onTestFinished(() => restoreHistoryCursorForTest(kind, prior))
    const now = new Date(Date.UTC(7450, 0, 1))
    const year = now.getUTCFullYear() - 7
    const boundary = new Date(Date.UTC(year, 0, 1))
    const olderBoundary = new Date(Date.UTC(year - 1, 0, 1))
    const eventDate = new Date(boundary.getTime() - 1)
    const member = await createTestMembership({ user_id: (await createTestUser()).id })
    const change = await insertTestRefundSourceBoundaryChange({
      userId: member.user_id,
      sourceId: member.membership_source_id,
      at: eventDate,
    })
    ids.push(change.targetId)
    await positionHistoryCursorForTest(kind, olderBoundary, olderBoundary, '7449-12-01')
    const run = () =>
      runDataRetentionCleanup(
        { batchSize: 1, maxBatches: 1 },
        {
          families: ['histories'],
          histories: {
            kinds: [kind],
            now,
            lowerBoundDate: eventDate,
            upperBoundDate: boundary,
            persistentCursorForTest: true,
          },
        },
      )
    expect((await run()).histories[kind]).toEqual({ scanned: 0, changed: 0, hasMore: false })
    expect((await run()).histories[kind].changed).toBe(1)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([])
  })

  it('keeps recent changes, open disputes, recent dispositions and held post authors', async () => {
    const kind = 'review_dispute_lifecycle_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const prior = await snapshotHistoryCursorForTest(kind)
    onTestFinished(() => restoreHistoryCursorForTest(kind, prior))

    const year = randomInt(3000, 9000)
    const now = new Date(Date.UTC(year, 6, 15))
    const cutoff = new Date(Date.UTC(year - 3, 6, 15))
    const old = new Date(cutoff.getTime() - 1)
    const author = await createTestUser()
    const heldAuthor = await createTestUser()
    const claimant = await createTestUser()
    const placer = await createTestUser({ administrator: true })

    async function dispute(authorId: string, at: Date, resolvedAt?: Date): Promise<string> {
      const suffix = randomUUID()
      const postId = await insertTestPost({
        title: 'Review dispute retention',
        slug: `review-retention-${suffix}`,
        markdown: 'Review dispute retention fixture.',
        postType: 'review',
        createdById: authorId,
      })
      const topicId = await insertTestTopic({
        name: `Review retention ${suffix}`,
        slug: `review-retention-${suffix}`,
        createdById: authorId,
      })
      await insertTestPostReview(postId, topicId, 3)
      const disputeId = await insertTestReviewDispute({
        postId,
        topicId,
        disputantUserId: claimant.id,
        createdAt: at,
        lifecycleCreatedAt: at,
      })
      if (resolvedAt) await resolveTestRetentionDispute(disputeId, resolvedAt)
      const [id] = await readTestReviewDisputeHistory(disputeId)
      if (!id) throw new Error('Expected the dispute fixture to write history')
      ids.push(id)
      return id
    }

    const [expired, current, open, recent, held] = await Promise.all([
      dispute(author.id, old, old),
      dispute(author.id, cutoff, cutoff),
      dispute(author.id, old),
      dispute(author.id, old, new Date(Date.UTC(year, 2, 15))),
      dispute(heldAuthor.id, old, old),
    ])
    const run = (reference: Date) =>
      runDataRetentionCleanup(
        { batchSize: 2, maxBatches: 4 },
        {
          families: ['histories'],
          histories: {
            kinds: [kind],
            now: reference,
            lowerBoundDate: old,
            upperBoundDate: new Date(cutoff.getTime() + 1),
            persistentCursorForTest: true,
          },
        },
      )
    await positionHistoryCursorForTest(kind, new Date(old.getTime() - 1))
    await runRetentionWithPendingHoldForTest(
      placer,
      heldAuthor.id,
      'deleteExpiredReviewDisputeChanges',
      held,
      () => run(now),
    )
    const remaining = await readRemainingHistoryIds(kind, ids)
    expect(remaining).toEqual([current, open, recent, held].toSorted())
    expect(remaining).not.toContain(expired)

    expect((await run(new Date(Date.UTC(year, 6, 16)))).histories[kind].changed).toBe(0)
    expect(await readRemainingHistoryIds(kind, ids)).toContain(current)
    expect((await run(new Date(Date.UTC(year, 7, 1)))).histories[kind].changed).toBe(1)
    expect(await readRemainingHistoryIds(kind, ids)).not.toContain(current)
  })

  it('keeps dispute history until the court hold on the second target is resolved', async () => {
    const kind = 'review_dispute_lifecycle_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { batch_size: 2 })
    const year = randomInt(3000, 9000)
    const lowerBoundDate = new Date(Date.UTC(year - 3, 6, 14))
    const upperBoundDate = new Date(lowerBoundDate.getTime() + 1)
    const now = new Date(Date.UTC(year, 6, 15))
    const { noticeId, historyId } = await createCopyrightDisputeFixture(lowerBoundDate, 1, 2)
    ids.push(historyId)
    const currentUser = await createTestUser({ administrator: true })
    const [first, second] = await readCopyrightNoticeTargetIds(noticeId!)
    const hold = { noticeId: noticeId!, actorUserId: currentUser.id, receivedAt: new Date() }
    await insertAssessedCopyrightLegalHold({ ...hold, targetId: first!, resolved: true })
    const assessmentId = await insertAssessedCopyrightLegalHold({ ...hold, targetId: second! })
    const histories = { kinds: [kind], now, lowerBoundDate, upperBoundDate } as const
    const limits = { batchSize: 2, maxBatches: 1 }
    const run = () => runDataRetentionCleanup(limits, { families: ['histories'], histories })
    expect((await run()).histories[kind].scanned).toBe(1)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([historyId])
    const ruling = { resolutionKind: 'dismissed', resolvedAt: new Date() } as const
    await resolveCopyrightLegalHold({ currentUser, assessmentId, ...ruling, rationale: 'Ended' })
    expect((await run()).histories[kind].changed).toBe(1)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([])
  })

  it('retires history beyond the placement and target limits when notices fit', async () => {
    const kind = 'review_dispute_lifecycle_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { batch_size: 1 })
    const year = randomInt(3000, 9000)
    const old = new Date(Date.UTC(year - 3, 6, 14))
    const [unreported, multiTarget] = await Promise.all([
      createCopyrightDisputeFixture(old, 0, 3),
      createCopyrightDisputeFixture(new Date(old.getTime() + 1), 1, 3),
    ])
    ids.push(unreported.historyId, multiTarget.historyId)
    const result = await runDataRetentionCleanup(
      { batchSize: 2, maxBatches: 1 },
      {
        families: ['histories'],
        histories: {
          kinds: [kind],
          now: new Date(Date.UTC(year, 6, 15)),
          lowerBoundDate: old,
          upperBoundDate: new Date(old.getTime() + 2),
        },
      },
    )
    expect(result.histories[kind].changed).toBe(2)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([])
  })

  it('preserves a concurrent copyright hold and resumes after the notice budget', async () => {
    const kind = 'review_dispute_lifecycle_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const prior = await snapshotHistoryCursorForTest(kind)
    onTestFinished(() => restoreHistoryCursorForTest(kind, prior))
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { batch_size: 1 })
    const year = randomInt(3000, 9000)
    const now = new Date(Date.UTC(year, 6, 15))
    const old = new Date(Date.UTC(year - 3, 6, 14))
    const last = new Date(old.getTime() + 3)
    const admin = await createTestUser({ administrator: true })
    const [held, oversized, secondOversized, expired] = await Promise.all([
      createCopyrightDisputeFixture(old),
      createCopyrightDisputeFixture(new Date(old.getTime() + 1), 6),
      createCopyrightDisputeFixture(new Date(old.getTime() + 2), 2),
      createCopyrightDisputeFixture(last),
    ])
    ids.push(held.historyId, oversized.historyId, secondOversized.historyId, expired.historyId)
    await positionHistoryCursorForTest(kind, new Date(old.getTime() - 1))
    const run = (maxBatches = 1) =>
      runDataRetentionCleanup(
        { batchSize: 2, maxBatches },
        {
          families: ['histories'],
          histories: {
            kinds: [kind],
            now,
            lowerBoundDate: old,
            upperBoundDate: new Date(last.getTime() + 1),
            persistentCursorForTest: true,
          },
        },
      )
    await runRetentionWithPendingCopyrightHoldForTest(
      admin,
      held.noticeId!,
      held.historyId,
      async () => {
        expect((await run()).histories[kind]).toEqual({
          scanned: 1,
          changed: 0,
          hasMore: true,
          noticeBudget: { limit: 1, deferred: 0 },
        })
      },
    )
    expect((await run(2)).histories[kind]).toEqual({
      scanned: 2,
      changed: 0,
      hasMore: true,
      noticeBudget: { limit: 1, deferred: 2 },
    })
    expect((await run()).histories[kind]).toEqual({
      scanned: 1,
      changed: 1,
      hasMore: false,
      noticeBudget: { limit: 1, deferred: 0 },
    })
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([
      held.historyId,
      oversized.historyId,
      secondOversized.historyId,
    ])
  })
})
