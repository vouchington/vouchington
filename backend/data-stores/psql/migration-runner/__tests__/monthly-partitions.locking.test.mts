import { describe, expect, it } from 'vitest'
import { ALL_MONTHLY_PARTITION_TABLES } from '../../config-driven/utils/partition-config.mts'
import { PARTITION_DROP_POLICIES } from '../../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../../types.mts'
import { guardAndRetireMonthlyPartition } from '../guard-and-retire-monthly-partition.mts'
import {
  lockMonthlyPartitionParent,
  lockRetirementReferenceTables,
  UnsupportedMonthlyPartitionLockError,
} from '../lock-monthly-partition-parent.mts'

describe('monthly partition retirement locks', () => {
  it('accepts the transactional monthly tables and their retirement reference sets', async () => {
    expect(ALL_MONTHLY_PARTITION_TABLES.length).toBeGreaterThan(0)
    await Promise.all(
      ALL_MONTHLY_PARTITION_TABLES.filter(
        ({ table }) => table !== 'reporting_source_day_events',
      ).map(async ({ table }) => {
        expect(PARTITION_DROP_POLICIES[table]).toBeDefined()
        const blockingStatements: string[] = []
        const blockingTx = (async (statement: string) => {
          blockingStatements.push(statement)
          return { rows: [] }
        }) as unknown as QueryExecutor
        await lockMonthlyPartitionParent(blockingTx, table, false)
        expect(blockingStatements).toEqual([
          `/* cleanupPartitions:lockParent */ LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`,
        ])

        const nowaitStatements: string[] = []
        const nowaitTx = (async (statement: string) => {
          nowaitStatements.push(statement)
          return { rows: [] }
        }) as unknown as QueryExecutor
        await lockMonthlyPartitionParent(nowaitTx, table, true)
        expect(nowaitStatements).toEqual([
          `/* cleanupPartitions:lockParent */ LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE NOWAIT`,
        ])
      }),
    )

    const referencePolicies = Object.entries(PARTITION_DROP_POLICIES).filter(
      ([, policy]) => (policy.retirementReferenceTables?.length ?? 0) > 0,
    )
    expect(referencePolicies.length).toBeGreaterThan(0)
    await Promise.all(
      referencePolicies.map(async ([, policy]) => {
        const references = policy.retirementReferenceTables!
        const statements: string[] = []
        const tx = (async (statement: string) => {
          statements.push(statement)
          return { rows: [] }
        }) as unknown as QueryExecutor
        await lockRetirementReferenceTables(tx, references)
        expect(statements).toEqual([
          `/* cleanupPartitions:lockReference */ LOCK TABLE ${references.join(', ')} IN ACCESS EXCLUSIVE MODE NOWAIT`,
        ])
      }),
    )
  })

  it('rejects unsupported retirement reference table sets and parent tables', async () => {
    const statements: string[] = []
    const transaction = (async (statement: string) => {
      statements.push(statement)
      return { rows: [] }
    }) as unknown as QueryExecutor
    const referenceError = await guardAndRetireMonthlyPartition(
      transaction,
      {
        table: 'topic_revisions',
        partition: 'topic_revisions__p_1999_12',
        upperBound: new Date('2000-01-01T00:00:00.000Z'),
      },
      {
        minimumRetentionDays: null,
        minimumRetentionMonths: 12,
        retirementReferenceTables: ['unexpected_table'],
      },
      new Date('2013-01-15T00:00:00.000Z'),
    ).catch((err: unknown) => err)
    expect(referenceError).toBeInstanceOf(UnsupportedMonthlyPartitionLockError)
    expect(referenceError).toMatchObject({
      code: 'unsupported_retirement_reference_tables',
      target: 'unexpected_table',
    })

    const parentError = await guardAndRetireMonthlyPartition(
      transaction,
      {
        table: 'unknown_monthly_table',
        partition: 'unknown_monthly_table__p_1999_12',
        upperBound: new Date('2000-01-01T00:00:00.000Z'),
      },
      { minimumRetentionDays: 30 },
      new Date('2013-01-15T00:00:00.000Z'),
    ).catch((err: unknown) => err)
    expect(parentError).toBeInstanceOf(UnsupportedMonthlyPartitionLockError)
    expect(parentError).toMatchObject({
      code: 'unsupported_monthly_partition_parent',
      target: 'unknown_monthly_table',
    })
    expect(statements).toEqual([])
  })
})
