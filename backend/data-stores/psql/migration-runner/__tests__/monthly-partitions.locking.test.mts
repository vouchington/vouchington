import { createCrawlRetirementRaceFixture } from '@voucha/test-helpers/crawl-partition-retirement-race'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { describe, expect, it } from 'vitest'
import { ALL_MONTHLY_PARTITION_TABLES } from '../../config-driven/utils/partition-config.mts'
import { PARTITION_DROP_POLICIES } from '../../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../../types.mts'
import { guardAndRetireMonthlyPartition } from '../guard-and-retire-monthly-partition.mts'
import {
  lockMonthlyPartitionParent,
  UnsupportedMonthlyPartitionLockError,
} from '../lock-monthly-partition-parent.mts'

describe('monthly partition retirement locks', () => {
  it('accepts the transactional monthly tables', async () => {
    expect(ALL_MONTHLY_PARTITION_TABLES.length).toBeGreaterThan(0)
    const fixture = await createCrawlRetirementRaceFixture()
    await Promise.all(
      ALL_MONTHLY_PARTITION_TABLES.map(async ({ table }) => {
        await using transaction = await fixture.begin()
        const statements = await captureScopedTestQueries(() =>
          lockMonthlyPartitionParent(transaction, table, 750),
        )
        expect(statements).toMatchObject([
          {
            text: "/* cleanupPartitions:lockBudget */ SELECT set_config('lock_timeout', $1, true)",
            values: ['750ms'],
          },
          {
            text: `/* cleanupPartitions:lockParent */ LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`,
            values: [],
          },
        ])
        expect(PARTITION_DROP_POLICIES[table]).toBeDefined()
      }),
    )
  })

  it('rejects an unsupported parent table', async () => {
    const statements: string[] = []
    const transaction = (async (statement: string) => {
      statements.push(statement)
      return { rows: [] }
    }) as unknown as QueryExecutor
    const parentError = await guardAndRetireMonthlyPartition(
      transaction,
      {
        table: 'copyright_repeat_infringer_reviews',
        partition: 'copyright_repeat_infringer_reviews__p_1999_12',
        upperBound: new Date('2000-01-01T00:00:00.000Z'),
      },
      { minimumRetentionDays: 30 },
      new Date('2013-01-15T00:00:00.000Z'),
    ).catch((err: unknown) => err)
    expect(parentError).toBeInstanceOf(UnsupportedMonthlyPartitionLockError)
    expect(parentError).toMatchObject({
      code: 'unsupported_monthly_partition_parent',
      target: 'copyright_repeat_infringer_reviews',
    })
    expect(statements).toEqual([])
  })
})
