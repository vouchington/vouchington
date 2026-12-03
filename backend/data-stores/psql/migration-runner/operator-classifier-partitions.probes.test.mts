import { describe, expect, it } from 'vitest'
import type { QueryExecutor } from '../types.mts'
import { CLASSIFIER_RESULT_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import { guardAndRetireClassifierResultRange } from './operator-classifier-partitions.mts'

const input = { fromDate: '2020-02-01', toDate: '2020-02-02' }
const range = parseClassifierPartitionRange(input)
const referenceDate = new Date('2026-10-23T00:00:00.000Z')

function createCapture() {
  const statements: string[] = []
  let pendingBatches = false
  let pendingRuns = false
  let attached = true
  const query = (async (statement: string) => {
    statements.push(statement)
    if (statement.includes('readClassifierChildren')) {
      return {
        rows: CLASSIFIER_RESULT_PARTITION_TABLES.flatMap(table => [
          { parent_table: table, partition_name: `${table}__default`, partition_bound: 'DEFAULT' },
          ...(attached
            ? [
                {
                  parent_table: table,
                  partition_name: `${table}__${range.nameSuffix}`,
                  partition_bound: `FOR VALUES FROM ('${range.fromId}'::uuid) TO ('${range.toId}'::uuid)`,
                },
              ]
            : []),
        ]),
      }
    }
    if (statement.includes('assertNoPendingClassifierWork:batches')) {
      return { rows: pendingBatches ? [{ '?column?': 1 }] : [] }
    }
    if (statement.includes('assertNoPendingClassifierWork:runs')) {
      return { rows: pendingRuns ? [{ '?column?': 1 }] : [] }
    }
    return { rows: [] }
  }) as unknown as QueryExecutor
  return {
    query,
    statements,
    setPendingBatches: (value: boolean) => {
      pendingBatches = value
    },
    setPendingRuns: (value: boolean) => {
      pendingRuns = value
    },
    setAttached: (value: boolean) => {
      attached = value
    },
  }
}

describe('operator classifier range retirement SQL contract', () => {
  it('refuses pending work before dropping a detached range', async () => {
    const capture = createCapture()
    capture.setPendingBatches(true)
    await expect(
      guardAndRetireClassifierResultRange(capture.query, input, 90, referenceDate),
    ).rejects.toThrow('incomplete batches')
    expect(capture.statements.some(statement => statement.includes(':drop'))).toBe(false)

    capture.statements.length = 0
    capture.setPendingBatches(false)
    capture.setPendingRuns(true)
    await expect(
      guardAndRetireClassifierResultRange(capture.query, input, 90, referenceDate),
    ).rejects.toThrow('pending runs')
    expect(capture.statements.some(statement => statement.includes(':drop'))).toBe(false)
  })

  it('checks pending work after detaching and before dropping all four children', async () => {
    const capture = createCapture()
    await guardAndRetireClassifierResultRange(capture.query, input, 90, referenceDate)
    const batchProbe = capture.statements.find(statement =>
      statement.includes('assertNoPendingClassifierWork:batches'),
    )!
    expect(batchProbe).toContain('run.decision_batch_id = batch.id')
    expect(batchProbe).toContain('run.terminal_failed_at IS NULL')
    const positions = (marker: string) =>
      capture.statements.flatMap((statement, index) => (statement.includes(marker) ? [index] : []))
    expect(positions('assertNoPendingClassifierWork:runs')[0]).toBeGreaterThan(
      positions('retireClassifierResultRange:detach').at(-1)!,
    )
    expect(positions('assertNoPendingClassifierWork:runs')[0]).toBeLessThan(
      positions('retireClassifierResultRange:drop')[0]!,
    )
    expect(positions('retireClassifierResultRange:detach')).toHaveLength(
      CLASSIFIER_RESULT_PARTITION_TABLES.length,
    )
    expect(positions('releaseDetachedCandidateReferences')).toHaveLength(2)
    expect(positions('releaseDetachedCandidateReferences').at(-1)).toBeLessThan(
      positions('retireClassifierResultRange:detach').at(-1)!,
    )
    expect(positions('retireClassifierResultRange:drop')).toHaveLength(
      CLASSIFIER_RESULT_PARTITION_TABLES.length,
    )

    capture.statements.length = 0
    capture.setAttached(false)
    await guardAndRetireClassifierResultRange(capture.query, input, 90, referenceDate)
    expect(capture.statements.some(statement => statement.includes(':detach'))).toBe(false)
  })
})
