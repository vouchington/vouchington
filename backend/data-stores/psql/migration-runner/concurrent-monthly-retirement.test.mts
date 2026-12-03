import { beforeAll, describe, expect, it } from 'vitest'
import {
  createConcurrentRetirementFixture,
  recoverReportingRetirementFixtures,
} from '@voucha/test-helpers/concurrent-partition-retirement'
import { reserveReportingRetirementParent } from '@voucha/test-helpers/reporting-retirement-reservation'
import type { QueryExecutor } from '../types.mts'
import { listMonthlyDropCandidates } from './monthly-partition-candidates.mts'
import { retireMonthlyPartitionCandidate } from './monthly-partitions.mts'
import type { PartitionDropCandidate } from './partition-drop-guard.mts'

async function cleanupOwnedMonth(candidate: PartitionDropCandidate, referenceDate: Date) {
  const outcome = await retireMonthlyPartitionCandidate(candidate, referenceDate, 500)
  expect(outcome).toMatchObject({ outcome: 'dropped' })
}

describe('concurrent monthly partition retirement', () => {
  beforeAll(async () => {
    const release = await reserveReportingRetirementParent()
    try {
      await recoverReportingRetirementFixtures(cleanupOwnedMonth)
      return release
    } catch (err) {
      await release()
      throw err
    }
  })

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
