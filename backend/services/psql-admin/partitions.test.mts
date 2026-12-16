import { PARTITION_POLICIES } from '@data-stores/psql/schema-growth-registry'
import { describe, expect, it } from 'vitest'
import { getPartitionStatus } from './partitions.mts'

describe('getPartitionStatus', () => {
  it('returns partitioned tables with Voucha drop-refusal policy wired', async () => {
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
        expect(partition.drop_refusal === null || typeof partition.drop_refusal === 'string').toBe(
          true,
        )
      }
    }
    const mcpAudit = result.tables.find(table => table.name === 'mcp_call_audit_events')
    expect(mcpAudit?.partitions).toMatchObject([
      { name: 'mcp_call_audit_events_default', drop_refusal: 'no-declared-retention' },
    ])
  })
})
