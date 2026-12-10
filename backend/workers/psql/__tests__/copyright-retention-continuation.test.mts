import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { enqueueDataRetentionCleanupContinuation } from '@queues/psql/enqueues'
import { psql } from '@queues/psql/queues'
import type { PsqlRetentionJobData } from '@queues/psql/types'
import {
  createCopyrightRetentionContinuationFixture,
  createCopyrightInactiveRetentionFixture,
} from '@voucha/test-helpers/copyright-retention-continuation'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import { readCopyrightOperationalRow } from '@voucha/test-helpers/copyright-operational-retention'
import { loseNextPsqlJobAddReplyForTest } from '@voucha/test-helpers/injected-failures'
import { createTestUserDirect } from '@voucha/test-helpers/entities/index'
import {
  readRetainedRepeatReviewRationales,
  seedExpiredRepeatReview,
} from '@voucha/test-helpers/copyright-caseless-history'
import processPsql from '../processors.mts'

describe('copyright retention continuation', () => {
  useCopyrightOperationalCursorReservation()
  it('continues across a full protected page with no case work', async () => {
    const [reviewer, first, second, third, eligible] = await Promise.all([
      createTestUserDirect({ extraRoles: ['moderator'] }),
      createTestUserDirect(),
      createTestUserDirect(),
      createTestUserDirect(),
      createTestUserDirect(),
    ])
    // Bound this fixture to a fresh slice of the shared database's expired review keys.
    const clockOffset = Date.now() % 86_400_000
    const date = (year: number, offset: number) =>
      new Date(Date.UTC(year, 0, 10) + clockOffset + offset)
    const [firstId, secondId, thirdId, eligibleId] = await Promise.all([
      seedExpiredRepeatReview(first.id, reviewer.id, 'current', date(1971, 0)),
      seedExpiredRepeatReview(second.id, reviewer.id, 'audit', date(1971, 1)),
      seedExpiredRepeatReview(third.id, reviewer.id, 'current', date(1971, 2)),
      seedExpiredRepeatReview(eligible.id, reviewer.id, 'none', date(1971, 3)),
    ])
    const runId = randomUUID()
    const childId = `data-retention-copyright__${runId}__2`
    const lastId = `data-retention-copyright__${runId}__3`
    onTestFinished(async () => {
      await Promise.all([childId, lastId].map(async id => (await psql.getJob(id))?.remove()))
    })
    const before = date(1977, 3).toISOString()
    const after = { id: firstId, outcomeAt: date(1971, -1).toISOString() }
    const options = { copyright: { limits: { batchSize: 2, maxBatches: 1 } } }
    const start = await processPsql(
      'dataRetentionCleanup',
      {
        continuation: {
          runId,
          step: 1,
          activeClassifierSweeps: [],
          activeMembershipFamilies: [],
          activePostModerationKinds: [],
          copyrightHistory: { family: 'repeatReviews', before, after },
        },
      },
      undefined,
      runId,
      options,
    )
    expect(start).toMatchObject({ scanned: 2, retired: 0, next: { id: secondId } })
    const child = await psql.getJob(childId)
    expect(child?.data).toMatchObject({
      continuation: {
        copyrightHistory: { family: 'repeatReviews', before, after: { id: secondId } },
      },
    })
    await expect(
      processPsql(
        'dataRetentionCleanup',
        child!.data as PsqlRetentionJobData,
        undefined,
        childId,
        options,
      ),
    ).resolves.toMatchObject({ scanned: 2, retired: 1, next: { id: eligibleId } })
    const last = await psql.getJob(lastId)
    await expect(
      processPsql(
        'dataRetentionCleanup',
        last!.data as PsqlRetentionJobData,
        undefined,
        lastId,
        options,
      ),
    ).resolves.toEqual({ scanned: 0, retired: 0 })
    await expect(
      readRetainedRepeatReviewRationales([firstId, secondId, thirdId, eligibleId]),
    ).resolves.toEqual([firstId, secondId, thirdId])
  })

  it('reuses an admitted child after enqueue failure and drains only the selected guest capabilities', async () => {
    const fixture = await createCopyrightRetentionContinuationFixture()
    expect(fixture.firstId.localeCompare(fixture.outsideId)).toBeLessThan(0)
    expect(fixture.outsideId.localeCompare(fixture.secondId)).toBeLessThan(0)
    const outsideBefore = await fixture.readOutsideState()
    expect(outsideBefore).toMatchObject([{ id: fixture.outsideId }])
    const options = {
      copyright: {
        guestCapabilityIds: [fixture.firstId, fixture.secondId],
        now: fixture.now,
        limits: { batchSize: 1, maxBatches: 1 },
      },
    }
    const runId = randomUUID()
    const copyrightIds = [1, 2, 3].map(step => `data-retention-copyright__${runId}__${step}`)
    onTestFinished(async () => {
      await Promise.all(copyrightIds.map(async id => (await psql.getJob(id))?.remove()))
    })
    const initial = await enqueueDataRetentionCleanupContinuation({
      runId,
      step: 1,
      activeClassifierSweeps: [],
      activeMembershipFamilies: [],
      activePostModerationKinds: [],
      copyrightFamilies: ['copyrightGuestCapabilities'],
    })
    const first = await psql.getJob(copyrightIds[0]!)
    expect(initial[0]?.id).toBe(first?.id)
    expect(first?.opts).toMatchObject({ ordering: { key: 'data_retention:cleanup' } })
    onTestFinished(
      loseNextPsqlJobAddReplyForTest(copyrightIds[1]!, new Error('enqueue acknowledgement failed')),
    )

    await expect(
      processPsql(
        'dataRetentionCleanup',
        first?.data as PsqlRetentionJobData,
        undefined,
        first!.id,
        options,
      ),
    ).rejects.toThrow('enqueue acknowledgement failed')
    expect(await readCopyrightOperationalRow(fixture.firstId)).toBe(false)
    expect(await readCopyrightOperationalRow(fixture.secondId)).toBe(true)
    const admitted = await psql.getJob(copyrightIds[1]!)
    expect(admitted?.data).toMatchObject({
      continuation: { copyrightFamilies: ['copyrightGuestCapabilities'] },
    })

    expect(
      await processPsql(
        'dataRetentionCleanup',
        first?.data as PsqlRetentionJobData,
        undefined,
        first!.id,
        options,
      ),
    ).toEqual({
      copyrightGuestCapabilities: { scanned: 1, deleted: 1, hasMore: true },
    })
    const second = await psql.getJob(copyrightIds[1]!)
    expect(second?.id).toBe(admitted?.id)
    expect(
      await processPsql(
        'dataRetentionCleanup',
        second?.data as PsqlRetentionJobData,
        undefined,
        second!.id,
        options,
      ),
    ).toEqual({ copyrightGuestCapabilities: { scanned: 0, deleted: 0, hasMore: false } })
    expect(await psql.getJob(copyrightIds[2]!)).toBeNull()
    expect(await readCopyrightOperationalRow(fixture.secondId)).toBe(false)
    expect(await fixture.readOutsideState()).toEqual(outsideBefore)
  })
  it('returns no families with default options when the continuation selects none', async () => {
    const outside = await createCopyrightInactiveRetentionFixture()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(outside.now)
      expect(await readCopyrightOperationalRow(outside.outsideId)).toBe(true)

      await expect(
        processPsql('dataRetentionCleanup', {
          continuation: {
            runId: randomUUID(),
            step: 1,
            activeClassifierSweeps: [],
            activeMembershipFamilies: [],
            activePostModerationKinds: [],
            copyrightFamilies: [],
          },
        }),
      ).resolves.toEqual({})
      expect(await readCopyrightOperationalRow(outside.outsideId)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
