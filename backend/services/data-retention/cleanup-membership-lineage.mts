import { getDataRetentionLimits } from './config.mts'
import type { QueryExecutor, TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { lockRefundAttributionAccounts } from './cleanup-histories-account-locks.mts'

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

export async function listRawMembershipRefundAttributionCandidates(
  query: TransactionQuery,
  params: readonly (string | number | null)[],
): Promise<{ id: string }[]> {
  const { rows } = await query<{ id: string }>(
    `/* listRawMembershipRefundAttributionCandidates */
     SELECT latest_change_id AS id FROM membership_refund_attributions
     WHERE latest_change_id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
       AND latest_change_id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
       AND latest_change_id < $2::uuid
     ORDER BY latest_change_id LIMIT $4`,
    params,
  )
  return rows
}

export async function listRawMembershipLineageBindingCandidates(
  query: TransactionQuery,
  params: readonly (string | number | null)[],
): Promise<{ id: string; released_at: string }[]> {
  // Preserve PostgreSQL microseconds across page boundaries.
  const { rows } = await query<{ id: string; released_at: string }>(
    `/* listRawMembershipLineageBindingCandidates */
     SELECT id, released_at::text AS released_at FROM membership_lineage_bindings
     WHERE user_id IS NULL AND released_at IS NOT NULL
       AND released_at < uuid_extract_timestamp($2::uuid)
       AND (released_at, id) > (COALESCE($5::timestamptz, '-infinity'::timestamptz),
         COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid))
       AND ($3::uuid IS NULL OR id >= $3::uuid)
       AND ($6::uuid IS NULL OR id < $6::uuid)
     ORDER BY membership_lineage_bindings.released_at, id LIMIT $4`,
    params,
  )
  return rows
}

export async function deleteExpiredMembershipRefundAttributions(
  query: TransactionQuery,
  ids: string[],
  cutoff: Date,
): Promise<number> {
  await lockRefundAttributionAccounts(query, ids)
  const result = await query(
    `/* deleteExpiredMembershipRefundAttributions */
     DELETE FROM membership_refund_attributions AS attribution
     USING membership_lineage_bindings AS binding
     WHERE attribution.latest_change_id = ANY($1::uuid[])
       AND binding.id = attribution.membership_lineage_binding_id
       AND binding.released_at IS NOT NULL
       AND binding.released_at < $2::timestamptz
       AND NOT EXISTS (
         SELECT 1 FROM membership_changes change
         WHERE change.id = attribution.latest_change_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM membership_operations operation
         WHERE operation.membership_lineage_binding_id = attribution.membership_lineage_binding_id
           AND operation.completed_at IS NULL
       )
       AND NOT EXISTS (
         SELECT 1 FROM user_legal_preservation_holds preservation_hold
         WHERE preservation_hold.account_user_id = attribution.user_id
           AND preservation_hold.released_at IS NULL
       )`,
    [ids, cutoff],
  )
  return result.rowCount ?? 0
}
