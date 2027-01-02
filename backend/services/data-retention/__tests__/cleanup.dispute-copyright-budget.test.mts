import { randomInt } from 'node:crypto'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { createCopyrightDisputeFixture } from '@voucha/test-helpers/copyright-dispute-retention-fixture'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { runRetentionWithPendingCopyrightHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import {
  positionHistoryCursorForTest,
  restoreHistoryCursorForTest,
  snapshotHistoryCursorForTest,
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { readCopyrightNoticeTargetId } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { insertAssessedCopyrightLegalHold } from '@voucha/test-helpers/data-stores/psql/copyright-review-target'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'
import { dataRetentionConfig } from '../config.mts'
import { logger } from '@ts-shared/utils/logger'

describe('review dispute copyright budget', () => {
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

  it('logs only committed deferrals when the next page fails to checkpoint', async () => {
    const kind = 'review_dispute_lifecycle_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const prior = await snapshotHistoryCursorForTest(kind)
    onTestFinished(() => restoreHistoryCursorForTest(kind, prior))
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { batch_size: 1 })
    const year = randomInt(3000, 9000)
    const old = new Date(Date.UTC(year - 3, 6, 14))
    const [first, second] = await Promise.all([
      createCopyrightDisputeFixture(old, 2),
      createCopyrightDisputeFixture(new Date(old.getTime() + 1), 2),
    ])
    ids.push(first.historyId, second.historyId)
    await positionHistoryCursorForTest(kind, new Date(old.getTime() - 1))
    const failure = new Error('Final history checkpoint failed')
    onTestFinished(
      beforePostgresTransactionQueryForTest(
        'checkpointHistoryRetentionCursor',
        ([name, , , complete]) => name === kind && complete === true,
        () => Promise.reject(failure),
      ),
    )
    const log = vi.spyOn(logger, 'info').mockImplementation(() => {})
    onTestFinished(() => {
      log.mockRestore()
    })
    await expect(
      runDataRetentionCleanup(
        { batchSize: 1, maxBatches: 2 },
        {
          families: ['histories'],
          histories: {
            kinds: [kind],
            now: new Date(Date.UTC(year, 6, 15)),
            lowerBoundDate: old,
            upperBoundDate: new Date(old.getTime() + 2),
            persistentCursorForTest: true,
          },
        },
      ),
    ).rejects.toMatchObject({
      message: 'History retention failed for review_dispute_lifecycle_changes',
      cause: failure,
    })
    expect((await snapshotHistoryCursorForTest(kind))?.cursor_id).toBe(first.historyId)
    expect(
      log.mock.calls.filter(
        ([, fields]) => fields?.event === 'review_dispute_history_budget_exceeded',
      ),
    ).toEqual([
      [
        'Review dispute history cleanup exceeded its budget',
        { event: 'review_dispute_history_budget_exceeded', limit: 1, deferred: 1 },
      ],
    ])
  })

  it('counts a full assessment budget overflow after notice discovery succeeds', async () => {
    const kind = 'review_dispute_lifecycle_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { batch_size: 1 })
    const year = randomInt(3000, 9000)
    const old = new Date(Date.UTC(year - 3, 6, 14))
    const { noticeId, historyId } = await createCopyrightDisputeFixture(old)
    ids.push(historyId)
    if (!noticeId) throw new Error('Expected one copyright notice')
    const assessment = {
      noticeId,
      targetId: await readCopyrightNoticeTargetId(noticeId),
      actorUserId: (await createTestUser({ administrator: true })).id,
      receivedAt: new Date(),
      resolved: true,
    }
    await Promise.all([
      insertAssessedCopyrightLegalHold(assessment),
      insertAssessedCopyrightLegalHold(assessment),
    ])
    const log = vi.spyOn(logger, 'info').mockImplementation(() => {})
    onTestFinished(() => {
      log.mockRestore()
    })
    const result = await runDataRetentionCleanup(
      { batchSize: 1, maxBatches: 1 },
      {
        families: ['histories'],
        histories: {
          kinds: [kind],
          now: new Date(Date.UTC(year, 6, 15)),
          lowerBoundDate: old,
          upperBoundDate: new Date(old.getTime() + 1),
        },
      },
    )
    expect(result.histories[kind]).toEqual({
      scanned: 1,
      changed: 0,
      hasMore: false,
      noticeBudget: { limit: 1, deferred: 1 },
    })
    expect(log).toHaveBeenCalledWith('Review dispute history cleanup exceeded its budget', {
      event: 'review_dispute_history_budget_exceeded',
      limit: 1,
      deferred: 1,
    })
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([historyId])
  })
})
