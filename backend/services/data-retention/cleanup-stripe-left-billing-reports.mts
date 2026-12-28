import { write } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import sql from 'sql-template-strings'
import type { MembershipOperationalCleanupOptions } from './cleanup-membership-operational.mts'
import { getRetentionCutoffDate } from './cleanup-options.mts'
import { getStripeLeftBillingReportRetentionDays } from './config.mts'
import { DEFAULT_BATCH_SIZE } from './cleanup-batches.mts'
import { normalizePositiveInteger } from './normalize-positive-integer.mts'

export type StripeLeftBillingReportCleanupOptions = Pick<
  MembershipOperationalCleanupOptions,
  'batchSize' | 'now' | 'recordIds' | 'lowerBoundDate'
>

/** One indexed page per job. A full page schedules a membership continuation. */
export async function cleanupStripeLeftBillingReports(
  options: StripeLeftBillingReportCleanupOptions,
) {
  const cutoff = getRetentionCutoffDate(getStripeLeftBillingReportRetentionDays(), options.now)
  const before = getMinUuidv7ForDate(cutoff)
  const batchSize = normalizePositiveInteger(options.batchSize, DEFAULT_BATCH_SIZE, 'batchSize')
  const statement = sql`/* cleanupStripeLeftBillingReports */
      DELETE FROM membership_source_left_billing_subscriptions
      WHERE id IN (
        SELECT id FROM membership_source_left_billing_subscriptions
        WHERE id < ${before}`
  if (options.lowerBoundDate)
    statement.append(sql` AND id >= ${getMinUuidv7ForDate(options.lowerBoundDate)}`)
  if (options.recordIds) statement.append(sql` AND id = ANY(${[...options.recordIds]}::uuid[])`)
  statement.append(sql` ORDER BY id LIMIT ${batchSize})`)
  const result = await write(statement)
  const deleted = result.rowCount ?? 0
  return { deleted, hasMore: deleted === batchSize }
}
