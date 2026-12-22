import { Batch } from '@glidemq/speedkey'
import { ANALYTICS_TABLES, type AnalyticsTableName } from '@data-stores/analytics/tables'
import { workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { workerQueueCommandClient } from './glide-mq-shared-client.mts'

// Other psql jobs can trim completed records. Keep progress through the following UTC day.
export const athenaProgressKey = (runDate: string) =>
  `${workerQueuePrefix ?? 'glide'}:{psql}:athena-retention:${runDate}`

export async function pendingAthenaTable(runDate: string) {
  const completed = await workerQueueCommandClient.hmget(
    athenaProgressKey(runDate),
    ANALYTICS_TABLES,
  )
  return ANALYTICS_TABLES.find((_, i) => completed[i] === null)
}

export async function recordAthenaAttempt(runDate: string, table: AnalyticsTableName) {
  const key = athenaProgressKey(runDate)
  const batch = new Batch(true).hset(key, { [table]: '1' }).expire(key, 2 * 24 * 60 * 60)
  await workerQueueCommandClient.exec(batch, true)
}
