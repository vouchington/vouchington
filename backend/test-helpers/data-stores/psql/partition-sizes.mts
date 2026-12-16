import type { QueryExecutor } from '@data-stores/psql'
import { createPrivateRaceSchema } from '../../private-race-schema.mts'
import { withPostgresTransactionForTest } from '../../postgres-transaction.mts'

export async function withAnalyzedRequestPartitions(
  check: (
    query: QueryExecutor,
    children: { relname: string; reltuples: number }[],
  ) => Promise<void>,
) {
  const schema = await createPrivateRaceSchema()
  await withPostgresTransactionForTest(async query => {
    await query(`/* partitionSizes:searchPath */ SET LOCAL search_path TO ${schema}, pg_catalog`)
    await query.client.query(`
    CREATE TABLE user_data_requests (id integer) PARTITION BY RANGE (id);
    CREATE TABLE requests_early PARTITION OF user_data_requests FOR VALUES FROM (0) TO (10);
    CREATE TABLE requests_late PARTITION OF user_data_requests FOR VALUES FROM (10) TO (20);
    INSERT INTO user_data_requests VALUES (1), (2), (10), (11), (12);
    ANALYZE requests_early;
    ANALYZE requests_late;
  `)
    const { rows } = await query<{
      relname: string
      reltuples: number
    }>(`/* partitionSizes:childStatistics */
    SELECT relname, reltuples FROM pg_class
    WHERE relnamespace = current_schema()::regnamespace
      AND relname IN ('requests_early', 'requests_late')
    ORDER BY relname`)
    await check(query, rows)
  })
}
