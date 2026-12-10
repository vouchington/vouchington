import { describe, expect, it } from 'vitest'
import { createCopyrightPartitionRetirementRecorder } from '@voucha/test-helpers/partition-retirement-failure'
import { COPYRIGHT_HISTORY_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import { listTestMonthlyDropCandidates } from '@voucha/test-helpers/monthly-partition-candidates'
import {
  listMonthlyDropCandidates,
  type PartitionCleanupCursor,
} from './monthly-partition-candidates.mts'
import {
  cleanupPartitions,
  retirePartitionsSequentially,
  retireMonthlyPartitionCandidate,
} from './monthly-partitions.mts'

type PartitionDropOutcome = Awaited<ReturnType<typeof retireMonthlyPartitionCandidate>>

type Recorder = ReturnType<typeof createCopyrightPartitionRetirementRecorder>

async function sweepRecorded(
  recorder: Recorder,
  referenceDate: Date,
): Promise<PartitionDropOutcome[]> {
  const { candidates } = await listMonthlyDropCandidates(recorder.query)
  return retirePartitionsSequentially(candidates, candidate =>
    retireMonthlyPartitionCandidate(candidate, referenceDate, recorder.begin),
  )
}

describe('copyright monthly partition retirement', () => {
  it('discovers bootstrapped copyright monthly children and preserves all ten inside six years', async () => {
    const tables = COPYRIGHT_HISTORY_PARTITION_TABLES.map(config => config.table)
    const candidates = await listTestMonthlyDropCandidates()
    const copyright = candidates.filter(candidate => tables.includes(candidate.table))
    expect(new Set(copyright.map(candidate => candidate.table))).toEqual(new Set(tables))
    expect(copyright.every(candidate => candidate.upperBound instanceof Date)).toBe(true)

    const outcomes: PartitionDropOutcome[] = []
    let after: PartitionCleanupCursor | undefined
    let finished = false
    for (let pageNumber = 0; pageNumber < 10; pageNumber++) {
      const page = await cleanupPartitions(new Date('1900-01-01T00:00:00.000Z'), {
        limit: 50,
        after,
      })
      outcomes.push(...page.outcomes)
      if (!page.hasMore) {
        finished = true
        break
      }
      after = page.nextCursor
      if (!after) throw new Error('Monthly cleanup page has no continuation cursor')
    }
    expect(finished).toBe(true)
    const copyrightOutcomes = outcomes.filter(outcome => tables.includes(outcome.table))
    expect(copyrightOutcomes).toHaveLength(copyright.length)
    expect(copyrightOutcomes.every(outcome => outcome.reason === 'inside-retention')).toBe(true)
  })

  it('routes all ten copyright children through guarded cleanup only at 72 calendar months', async () => {
    const tables = COPYRIGHT_HISTORY_PARTITION_TABLES.map(config => config.table)
    const before = createCopyrightPartitionRetirementRecorder(tables)
    const refusals = await sweepRecorded(before, new Date('2026-02-28T23:59:59.999Z'))
    expect(refusals).toHaveLength(tables.length)
    expect(refusals.every(outcome => outcome.reason === 'inside-retention')).toBe(true)
    expect(
      before.statements.some(statement => statement.includes('retireMonthlyPartition:drop')),
    ).toBe(false)

    const boundary = createCopyrightPartitionRetirementRecorder(tables)
    const routed = await sweepRecorded(boundary, new Date('2026-03-01T00:00:00.000Z'))
    expect(routed).toHaveLength(tables.length)
    expect(routed.every(outcome => outcome.outcome === 'dropped')).toBe(true)
    const holdLocks = boundary.statements.flatMap((statement, index) =>
      statement.includes('cleanupPartitions:lockHolds') ? [index] : [],
    )
    const holdChecks = boundary.statements.flatMap((statement, index) =>
      statement.includes('getPartitionDropRefusal:copyrightLegalHold') ? [index] : [],
    )
    const partyLocks = boundary.statements.flatMap((statement, index) =>
      statement.includes('cleanupPartitions:lockCopyrightParties') ? [index] : [],
    )
    const parentLocks = boundary.statements.flatMap((statement, index) =>
      statement.includes('cleanupPartitions:lockParent') ? [index] : [],
    )
    expect(partyLocks).toHaveLength(tables.length)
    expect(partyLocks.every((index, position) => index < parentLocks[position]!)).toBe(true)
    expect(holdLocks).toHaveLength(tables.length)
    expect(holdChecks).toHaveLength(tables.length)
    expect(holdLocks.every((index, position) => index < holdChecks[position]!)).toBe(true)
    expect(
      boundary.statements.filter(statement => statement.includes('retireMonthlyPartition:detach')),
    ).toHaveLength(tables.length)
    expect(
      boundary.statements.filter(statement => statement.includes('retireMonthlyPartition:drop')),
    ).toHaveLength(tables.length)
  })
})
