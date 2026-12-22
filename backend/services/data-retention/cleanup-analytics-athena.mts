import { enqueueAthenaRetention } from '@queues/psql/enqueues/athena-retention'
import {
  pendingAthenaTable,
  recordAthenaAttempt,
} from '@data-stores/valkey-glide-mq/athena-retention-progress'
import type { AthenaRetentionData } from '@queues/psql/types'
import onError from '@modules/on-error'
import { ANALYTICS_ATHENA_DATABASE, queryAthena } from '@data-stores/analytics/athena-query'
import { ANALYTICS_TABLES } from '@data-stores/analytics/tables'
import { getCutoffDate, WHOLE_FILE_RETENTION_DAYS } from '@data-stores/analytics/retention'
import { dataRetentionConfig } from './config.mts'

// Athena does not support execution parameters for DELETE. Only emit UTC calendar dates.
function dateLiteral(now: Date, days: number): string {
  const date = getCutoffDate(now, days)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError('Invalid retention cutoff')
  return `DATE '${date}'`
}

function enabled() {
  return (
    process.env.ANALYTICS_BACKEND === 'firehose' &&
    dataRetentionConfig.fields.get('athena_cleanup_enabled') === true
  )
}

export async function seedAthenaRetention(timestamp: number) {
  await dataRetentionConfig.waitForInitialization()
  if (!enabled()) return
  const runDate = new Date(timestamp).toISOString().slice(0, 10)
  const table = await pendingAthenaTable(runDate)
  if (table && enabled()) await enqueueAthenaRetention({ runDate, table })
}

export async function cleanupAnalyticsAthena(data?: Partial<AthenaRetentionData>): Promise<void> {
  const index = ANALYTICS_TABLES.findIndex(name => name === data?.table)
  const table = ANALYTICS_TABLES[index]
  if (!table) throw new Error('Unknown Athena retention table')
  const runDate = data?.runDate
  if (
    typeof runDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(runDate) ||
    !Number.isFinite(Date.parse(runDate)) ||
    new Date(runDate).toISOString().slice(0, 10) !== runDate ||
    Date.parse(runDate) > Date.now()
  )
    throw new Error('Invalid Athena retention date')
  await dataRetentionConfig.waitForInitialization()
  if (!enabled()) return
  const pending = await pendingAthenaTable(runDate)
  const next = ANALYTICS_TABLES[index + 1]
  if (pending === table) {
    if (!enabled() || !(await deleteExpired(table, new Date(runDate)))) return
    await recordAthenaAttempt(runDate, table)
  } else if (pending !== next) return
  // A retry after recording the attempt repairs a missed handoff. Never swallow enqueue errors.
  if (next && enabled()) await enqueueAthenaRetention({ runDate, table: next })
}

async function deleteExpired(table: AthenaRetentionData['table'], now: Date) {
  const days = WHOLE_FILE_RETENTION_DAYS[table]
  try {
    const predicate =
      typeof days === 'number'
        ? `event_date < ${dateLiteral(now, days)}`
        : `event_date < ${dateLiteral(now, days.landing)} OR (event_date < ${dateLiteral(now, days.other)} AND page_kind IS DISTINCT FROM 'landing_page')`
    const result = await queryAthena(
      `DELETE FROM ${ANALYTICS_ATHENA_DATABASE}.${table} WHERE ${predicate}`,
      [],
      { skipResults: true },
    )
    if (result.status === 'not_configured') {
      onError(new Error('Analytics retention requires an Athena workgroup and catalog'))
      return false
    }
  } catch (err) {
    onError(new Error(`Athena retention failed for ${table}`, { cause: err }))
  }
  return true
}
