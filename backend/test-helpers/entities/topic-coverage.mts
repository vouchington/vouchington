import * as psql from '@data-stores/psql'
import sql from 'sql-template-strings'
import { vi } from 'vitest'

// Shadow only the two global coverage inputs. PostgreSQL still executes the production query.
export async function withMergedTopicMetrics<T>(run: () => Promise<T>): Promise<T> {
  const read = psql.read
  const spy = vi.spyOn(psql, 'read').mockImplementation((statement, ...options) => {
    if (typeof statement === 'string' || !statement.text.startsWith('/* getNetworkEffects */')) {
      return read(statement, ...options)
    }
    const fixture = sql`/* mergedTopicCoverage */
      WITH topics(id, deleted_at, merged_into_topic_id) AS (
        VALUES (1, NULL::timestamptz, NULL::int), (2, NULL, NULL), (3, NULL, 1)
      ), topic_metrics(topic_id, ratings__count__1, ratings__count__2,
                       ratings__count__3, ratings__count__4, ratings__count__5) AS (
        VALUES (1, 0, 0, 0, 0, 5), (2, 0, 0, 0, 0, 4), (3, 0, 0, 0, 0, 5)
      )
      SELECT * FROM (`
    return read(fixture.append(statement).append(') AS network_effects'), ...options)
  })
  try {
    return await run()
  } finally {
    spy.mockRestore()
  }
}
