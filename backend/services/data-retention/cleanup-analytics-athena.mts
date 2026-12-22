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

export async function cleanupAnalyticsAthena(): Promise<void> {
  if (
    process.env.ANALYTICS_BACKEND !== 'firehose' ||
    dataRetentionConfig.fields.get('athena_cleanup_enabled') !== true
  )
    return
  const now = new Date()
  for (const table of ANALYTICS_TABLES) {
    const days = WHOLE_FILE_RETENTION_DAYS[table]
    try {
      const predicate =
        typeof days === 'number'
          ? `event_date < ${dateLiteral(now, days)}`
          : `event_date < ${dateLiteral(now, days.landing)} OR (event_date < ${dateLiteral(now, days.other)} AND page_kind IS DISTINCT FROM 'landing_page')`
      // oxlint-disable-next-line no-await-in-loop -- limit the workgroup to one retention query at a time.
      const result = await queryAthena(
        `DELETE FROM ${ANALYTICS_ATHENA_DATABASE}.${table} WHERE ${predicate}`,
        [],
        { skipResults: true },
      )
      if (result.status === 'not_configured') {
        onError(new Error('Analytics retention requires an Athena workgroup and catalog'))
        return
      }
    } catch (err) {
      onError(new Error(`Athena retention failed for ${table}`, { cause: err }))
    }
  }
}
