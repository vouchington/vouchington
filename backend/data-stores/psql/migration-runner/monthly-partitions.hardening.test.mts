import { describe, expect, it } from 'vitest'
import { createCopyrightPartitionRetirementRecorder } from '@voucha/test-helpers/partition-retirement-failure'
import { COPYRIGHT_HISTORY_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import { listTestMonthlyDropCandidates } from '@voucha/test-helpers/monthly-partition-candidates'
import { listMonthlyDropCandidates } from './monthly-partition-candidates.mts'
import {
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
  it('excludes copyright history from monthly retirement admission', async () => {
    const tables = new Set(COPYRIGHT_HISTORY_PARTITION_TABLES.map(config => config.table))
    const candidates = await listTestMonthlyDropCandidates()
    expect(candidates.filter(candidate => tables.has(candidate.table))).toEqual([])
  })

  it('refuses to detach copyright history even after the former cutoff', async () => {
    const tables = COPYRIGHT_HISTORY_PARTITION_TABLES.map(config => config.table)
    const recorder = createCopyrightPartitionRetirementRecorder(tables)
    const outcomes = await sweepRecorded(recorder, new Date('2100-03-01T00:00:00.000Z'))
    expect(outcomes).toHaveLength(tables.length)
    expect(outcomes.every(outcome => outcome.reason === 'no-declared-retention')).toBe(true)
    expect(
      recorder.statements.some(statement => statement.includes('retireMonthlyPartition:detach')),
    ).toBe(false)
  })
})
