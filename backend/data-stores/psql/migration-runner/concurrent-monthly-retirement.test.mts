import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createConcurrentRetirementFixture,
  recoverReportingRetirementFixtures,
} from '@voucha/test-helpers/concurrent-partition-retirement'
import { reserveReportingRetirementParent } from '@voucha/test-helpers/reporting-retirement-reservation'
import type { QueryExecutor } from '../types.mts'
import { retireMonthlyPartitionConcurrently } from './concurrent-monthly-retirement.mts'
import { listMonthlyDropCandidates } from './monthly-partition-candidates.mts'
import { retireMonthlyPartitionCandidate } from './monthly-partitions.mts'
import type { PartitionDropCandidate } from './partition-drop-guard.mts'

async function cleanupOwnedMonth(candidate: PartitionDropCandidate, referenceDate: Date) {
  const outcome = await retireMonthlyPartitionCandidate(candidate, referenceDate, 500)
  expect(outcome).toMatchObject({ outcome: 'dropped' })
}

describe('concurrent retirement catalog checks', () => {
  const candidate = {
    table: 'reporting_source_day_events',
    partition: 'reporting_source_day_events__p_2000_01',
    upperBound: new Date('2000-02-01T00:00:00.000Z'),
  }

  it('rejects a candidate with an inconsistent expiration bound before querying', async () => {
    const query = vi.fn<() => never>()
    await expect(
      retireMonthlyPartitionConcurrently(query, {
        ...candidate,
        upperBound: new Date('2000-01-01T00:00:00.000Z'),
      }),
    ).rejects.toThrow('Invalid retirement range')
    expect(query).not.toHaveBeenCalled()
  })

  it.each([
    {
      state: { attached: true, bound: 'DEFAULT' },
      error: 'Concurrent retirement requires explicit monthly ranges',
    },
    {
      state: { attached: false, is_partition: false, marked: false },
      error: 'Refusing to drop an unverified retirement child',
    },
  ])(
    'refuses unsafe catalog state without changing the child ($error)',
    async ({ state, error }) => {
      const query = vi.fn<QueryExecutor>().mockResolvedValue({
        rows: [state],
        rowCount: 1,
        command: 'SELECT',
        oid: 0,
        fields: [],
      })
      await expect(
        retireMonthlyPartitionConcurrently(query as unknown as QueryExecutor, candidate),
      ).rejects.toThrow(error)
      expect(query).toHaveBeenCalledTimes(1)
    },
  )
})

describe('concurrent monthly partition retirement', () => {
  const reservationWaitMs = 15_000
  // no-mistakes-timeout-reason: parallel runs wait for both cases and cleanup in the preceding suite
  beforeAll(async () => {
    const release = await reserveReportingRetirementParent(AbortSignal.timeout(reservationWaitMs))
    try {
      await recoverReportingRetirementFixtures(cleanupOwnedMonth)
      return release
    } catch (err) {
      await release()
      throw err
    }
  }, 20_000)

  it('commits a sibling insert during detach and finalizes the interrupted retirement', async () => {
    const fixture = await createConcurrentRetirementFixture(cleanupOwnedMonth)
    const retire = (query?: QueryExecutor) =>
      retireMonthlyPartitionCandidate(
        fixture.candidate,
        fixture.referenceDate,
        500,
        undefined,
        undefined,
        undefined,
        query,
      )

    await expect(fixture.interruptDetachDuringSiblingWrite(retire)).resolves.toMatchObject({
      reason: 'lock-contention',
    })
    await expect(fixture.pending()).resolves.toBe(true)
    await expect(fixture.siblingExists()).resolves.toBe(true)
    await expect(retire()).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.retiredTableExists()).resolves.toBe(false)
    await expect(fixture.siblingExists()).resolves.toBe(true)
  })

  it('rediscovers and drops a detached child after an interrupted drop', async () => {
    const fixture = await createConcurrentRetirementFixture(cleanupOwnedMonth)
    const { candidate, referenceDate } = fixture
    await expect(
      retireMonthlyPartitionCandidate(
        candidate,
        referenceDate,
        500,
        undefined,
        undefined,
        undefined,
        fixture.refuseDrop,
      ),
    ).resolves.toMatchObject({ reason: 'retirement-error' })
    await expect(fixture.retiredTableExists()).resolves.toBe(true)
    await expect(fixture.pending()).resolves.toBeUndefined()
    await expect(
      listMonthlyDropCandidates(undefined, 1, {
        priority: 2,
        partition: candidate.partition.replace(/01$/u, '00'),
      }),
    ).resolves.toMatchObject({ candidates: [candidate] })
    await expect(
      retireMonthlyPartitionCandidate(candidate, referenceDate, 500),
    ).resolves.toMatchObject({
      outcome: 'dropped',
    })
    await expect(fixture.retiredTableExists()).resolves.toBe(false)
  })
})
