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
  it('takes referenced-table NOWAIT locks before any topic history lock', async () => {
    const statements: string[] = []
    const transaction = (async (statement: string) => {
      statements.push(statement)
      if (statement.includes('lockReference')) throw new Error('referenced table busy')
      return { rows: [] }
    }) as unknown as QueryExecutor
    await expect(
      guardAndRetireMonthlyPartition(
        transaction,
        {
          table: 'topic_revisions',
          partition: 'topic_revisions__p_1999_12',
          upperBound: new Date('2000-01-01T00:00:00.000Z'),
        },
        {
          minimumRetentionDays: null,
          minimumRetentionMonths: 12,
          retirementReferenceTables: ['topics', 'users'],
        },
        new Date('2013-01-15T00:00:00.000Z'),
        500,
      ),
    ).rejects.toThrow('referenced table busy')
    expect(statements).toEqual([
      '/* cleanupPartitions:lockReference */ LOCK TABLE topics, users IN ACCESS EXCLUSIVE MODE NOWAIT',
    ])
  })

  it('takes both topic history locks without waiting after referenced-table locks', async () => {
    const statements: string[] = []
    const transaction = (async (statement: string) => {
      statements.push(statement)
      if (statement.includes('lockCandidate')) throw new Error('child busy')
      return { rows: [] }
    }) as unknown as QueryExecutor
    await expect(
      guardAndRetireMonthlyPartition(
        transaction,
        {
          table: 'topic_revisions',
          partition: 'topic_revisions__p_1999_12',
          upperBound: new Date('2000-01-01T00:00:00.000Z'),
        },
        {
          minimumRetentionDays: null,
          minimumRetentionMonths: 12,
          retirementReferenceTables: ['topics', 'users'],
        },
        new Date('2013-01-15T00:00:00.000Z'),
        500,
      ),
    ).rejects.toThrow('child busy')
    expect(statements).toEqual([
      '/* cleanupPartitions:lockReference */ LOCK TABLE topics, users IN ACCESS EXCLUSIVE MODE NOWAIT',
      '/* cleanupPartitions:lockParent */ LOCK TABLE topic_revisions IN ACCESS EXCLUSIVE MODE NOWAIT',
      '/* cleanupPartitions:lockCandidate */ LOCK TABLE topic_revisions__p_1999_12 IN ACCESS EXCLUSIVE MODE NOWAIT',
    ])
  })

  it.each([
    ['post_clearance_changes', 'moderation_training_feedbacks, posts, retained_user_identities'],
    [
      'community_post_review_changes',
      'communities, community_post_reviews, retained_user_identities',
    ],
    ['post_revisions', 'posts, users'],
    ['review_dispute_lifecycle_changes', 'review_disputes, retained_user_identities'],
  ])('locks %s referenced tables, parent, and child without waiting', async (table, references) => {
    const statements: string[] = []
    const transaction = (async (statement: string) => {
      statements.push(statement)
      if (statement.includes('lockCandidate')) throw new Error('child busy')
      return { rows: [] }
    }) as unknown as QueryExecutor
    await expect(
      guardAndRetireMonthlyPartition(
        transaction,
        {
          table,
          partition: `${table}__p_2000_01`,
          upperBound: new Date('2000-02-01T00:00:00.000Z'),
        },
        PARTITION_DROP_POLICIES[table],
        new Date('2013-01-15T00:00:00.000Z'),
        500,
      ),
    ).rejects.toThrow('child busy')
    expect(statements).toEqual([
      `/* cleanupPartitions:lockReference */ LOCK TABLE ${references} IN ACCESS EXCLUSIVE MODE NOWAIT`,
      `/* cleanupPartitions:lockParent */ LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE NOWAIT`,
      `/* cleanupPartitions:lockCandidate */ LOCK TABLE ${table}__p_2000_01 IN ACCESS EXCLUSIVE MODE NOWAIT`,
    ])
  })

  it.each([
    'crawl_chunks',
    'crawls',
    'session_referral_attributions',
    'copyright_repeat_infringer_reviews',
  ])('locks %s parent before child when no referenced-table lock precedes it', async table => {
    const statements: string[] = []
    const transaction = (async (statement: string) => {
      statements.push(statement)
      if (statement.includes('lockCandidate')) throw new Error('child busy')
      return { rows: [] }
    }) as unknown as QueryExecutor
    await expect(
      guardAndRetireMonthlyPartition(
        transaction,
        {
          table,
          partition: `${table}__p_2000_01`,
          upperBound: new Date('2000-02-01T00:00:00.000Z'),
        },
        PARTITION_DROP_POLICIES[table],
        new Date('2013-01-15T00:00:00.000Z'),
        500,
      ),
    ).rejects.toThrow('child busy')
    const expected = PARTITION_DROP_POLICIES[table]?.copyrightHistory
      ? [
          '/* cleanupPartitions:lockCopyrightParties */ LOCK TABLE copyright_notice_thread_party_generations IN SHARE MODE',
          `/* cleanupPartitions:lockParent */ LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`,
          `/* cleanupPartitions:lockCandidate */ LOCK TABLE ${table}__p_2000_01 IN ACCESS EXCLUSIVE MODE`,
        ]
      : [
          `/* cleanupPartitions:lockParent */ LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`,
          `/* cleanupPartitions:lockCandidate */ LOCK TABLE ${table}__p_2000_01 IN ACCESS EXCLUSIVE MODE`,
        ]
    expect(statements).toEqual(expected)
  })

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
      500,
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
      500,
    ).catch((err: unknown) => err)
    expect(parentError).toBeInstanceOf(UnsupportedMonthlyPartitionLockError)
    expect(parentError).toMatchObject({
      code: 'unsupported_monthly_partition_parent',
      target: 'unknown_monthly_table',
    })
    expect(statements).toEqual([])
  })
})
