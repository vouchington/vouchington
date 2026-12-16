import { describe, expect, it } from 'vitest'
import { createPrivateRaceSchema } from '@voucha/test-helpers/private-race-schema'
import { beginTransaction } from './setup.mts'
import { readPartitionSizes } from './partition-sizes.mts'

describe('readPartitionSizes', () => {
  it('sums analyzed child statistics for both the admin list and split admission', async () => {
    const schema = await createPrivateRaceSchema()
    await using query = await beginTransaction()
    await query(`/* partitionSizes:searchPath */ SET LOCAL search_path TO ${schema}, pg_catalog`)
    await query.client.query(`
    CREATE TABLE user_data_requests (id integer) PARTITION BY RANGE (id);
    CREATE TABLE requests_early PARTITION OF user_data_requests FOR VALUES FROM (0) TO (10);
    CREATE TABLE requests_late PARTITION OF user_data_requests FOR VALUES FROM (10) TO (20);
    INSERT INTO user_data_requests VALUES (1), (2), (10), (11), (12);
    ANALYZE requests_early;
    ANALYZE requests_late;
  `)
    const { rows } = await query(`/* partitionSizes:childStatistics */
    SELECT relname, reltuples FROM pg_class
    WHERE relnamespace = current_schema()::regnamespace
      AND relname IN ('requests_early', 'requests_late')
    ORDER BY relname`)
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
