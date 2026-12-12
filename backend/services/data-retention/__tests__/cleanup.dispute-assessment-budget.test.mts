import { randomInt } from 'node:crypto'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { createCopyrightDisputeFixture } from '@voucha/test-helpers/copyright-dispute-retention-fixture'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { readCopyrightNoticeTargetId } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { insertAssessedCopyrightLegalHold } from '@voucha/test-helpers/data-stores/psql/copyright-review-target'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'
import { dataRetentionConfig } from '../config.mts'

describe('review dispute assessment budget', () => {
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
    const log = vi.spyOn(console, 'info').mockImplementation(() => {})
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
    expect(log).toHaveBeenCalledWith('review_dispute_history_budget_exceeded', {
      limit: 1,
      deferred: 1,
    })
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([historyId])
  })
})
