import { getDataRetentionLimits } from './config.mts'
import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function releaseMembershipLineageBindings(
  query: QueryExecutor,
  userId: string,
  batchSize = getDataRetentionLimits().batchSize,
): Promise<number> {
  const { rowCount } =
    await query(sql`/* cleanupSoftDeletedUserBatch: release membership lineage bindings */
    WITH candidates AS (SELECT id FROM membership_lineage_bindings
      WHERE user_id = ${userId} AND released_at IS NULL
      ORDER BY id LIMIT ${batchSize})
    UPDATE membership_lineage_bindings
    SET released_at = clock_timestamp(),
        release_reason = 'account_hard_deleted'
    WHERE id IN (SELECT id FROM candidates) AND released_at IS NULL`)
  return rowCount ?? 0
}

export async function detachProviderMembershipSources(
  query: QueryExecutor,
  userId: string,
  batchSize = getDataRetentionLimits().batchSize,
): Promise<number> {
  const { rowCount } =
    await query(sql`/* cleanupSoftDeletedUserBatch: detach provider membership sources */
    WITH candidates AS (SELECT id FROM membership_sources
      WHERE user_id = ${userId} AND membership_provider_lineage_id IS NOT NULL
      ORDER BY id LIMIT ${batchSize})
    UPDATE membership_sources
    SET user_id = NULL
    WHERE id IN (SELECT id FROM candidates) AND user_id = ${userId}`)
  return rowCount ?? 0
}

export async function deleteExpiredMembershipLineageBindings(
  query: QueryExecutor,
  ids: string[],
  cutoff: Date,
): Promise<number> {
  // Final purge clears user_id only after it has checked account preservation holds.
  const result = await query(
    `/* deleteExpiredMembershipLineageBindings */
     DELETE FROM membership_lineage_bindings AS binding
     WHERE binding.id = ANY($1::uuid[])
       AND binding.released_at < $2::timestamptz
       AND binding.user_id IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM membership_operations operation
         WHERE operation.membership_lineage_binding_id = binding.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM membership_ineligible_purchase_reversal_cases reversal_case
         WHERE reversal_case.membership_lineage_binding_id = binding.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM membership_stripe_purchase_collision_reviews review
         WHERE review.membership_lineage_binding_id = binding.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM membership_stripe_purchase_collision_work_items work
         WHERE work.membership_lineage_binding_id = binding.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM membership_refund_attributions attribution
         WHERE attribution.membership_lineage_binding_id = binding.id
       )`,
    [ids, cutoff],
  )
  return result.rowCount ?? 0
}
