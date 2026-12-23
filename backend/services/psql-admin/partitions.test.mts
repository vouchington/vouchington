import { PARTITION_DROP_POLICIES } from '@data-stores/psql/config-driven/utils/partition-drop-policies'
import {
  getMonthlyPartitionUpperBound,
  getPartitionDropAgeRefusal,
} from '@data-stores/psql/migration-runner/partition-drop-guard'
import { PARTITION_POLICIES } from '@data-stores/psql/schema-growth-registry'
import { describe, expect, it } from 'vitest'
import { getPartitionStatus } from './partitions.mts'

describe('getPartitionStatus', () => {
  it('returns partitioned tables with Vouchington drop-refusal policy wired', async () => {
    const referenceDate = new Date()
    const splitRefusal = expect.stringMatching(
      /^(inside-retention|check-pending|no-declared-retention)$/,
    )
    const result = await getPartitionStatus()
    expect(result.tables.map(table => table.name)).toEqual([...PARTITION_POLICIES.keys()])
    expect(result.tables.find(table => table.name === 'user_data_requests')).toMatchObject({
      split_operator: 'user-data-request',
      minimum_split_rows: 10_000_000,
      high_water_rows: 100_000_000,
    })
    expect(result.tables.find(table => table.name === 'crawls')?.split_operator).toBeNull()
    for (const table of result.tables) {
      expect(table.estimated_rows).toBeGreaterThanOrEqual(0)
      for (const partition of table.partitions) {
        expect(typeof partition.bound).toBe('string')
        expect(typeof partition.name).toBe('string')
        const policy = PARTITION_DROP_POLICIES[table.name]
        const expected =
          partition.bound === 'DEFAULT' ||
          (!table.split_operator && policy?.minimumRetentionDays == null)
            ? 'no-declared-retention'
            : table.split_operator
              ? splitRefusal
              : (getPartitionDropAgeRefusal(
                  {
                    table: table.name,
                    partition: partition.name,
                    upperBound: getMonthlyPartitionUpperBound(table.name, partition.name),
                  },
                  policy,
                  referenceDate,
                ) ?? (policy?.inFlightPredicates?.length ? 'check-pending' : null))
        expect(partition.drop_refusal).toEqual(expected)
      }
    }
    const mcpAudit = result.tables.find(table => table.name === 'mcp_call_audit_events')
    expect(mcpAudit?.partitions).toMatchObject([
      { name: 'mcp_call_audit_events_default', drop_refusal: 'no-declared-retention' },
    ])
  })
})
