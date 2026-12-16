import { describe, expect, it } from 'vitest'
import { withAnalyzedRequestPartitions } from '@voucha/test-helpers/data-stores/psql/partition-sizes'
import { readPartitionSizes } from './partition-sizes.mts'

describe('readPartitionSizes', () => {
  it('sums analyzed child statistics for both the admin list and split admission', async () => {
    await withAnalyzedRequestPartitions(async (query, rows) => {
      expect(rows).toEqual([
        { relname: 'requests_early', reltuples: 2 },
        { relname: 'requests_late', reltuples: 3 },
      ])
      const tables = await readPartitionSizes(query)
      const requests = tables.find(table => table.name === 'user_data_requests')
      expect(requests?.estimated_rows).toBe(5)
      expect(requests?.children).toMatchObject([
        { name: 'requests_early', bound: 'FOR VALUES FROM (0) TO (10)' },
        { name: 'requests_late', bound: 'FOR VALUES FROM (10) TO (20)' },
      ])
      const family = await readPartitionSizes(query, 'user-data-request')
      expect(family.find(table => table.name === 'user_data_requests')?.estimated_rows).toBe(5)
    })
  })
})
