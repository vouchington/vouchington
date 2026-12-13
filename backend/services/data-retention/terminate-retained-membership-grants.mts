import { getDataRetentionLimits } from './config.mts'
import type { QueryExecutor } from '@data-stores/psql'
import { DELETED_USER_ID } from '@services/users/constants'
import sql from 'sql-template-strings'

export async function terminateRetainedMembershipGrants(
  query: QueryExecutor,
  userId: string,
  batchSize = getDataRetentionLimits().batchSize,
): Promise<number> {
  const { rows } =
    await query(sql`/* cleanupSoftDeletedUserBatch: terminate retained membership grants */
    WITH boundary AS MATERIALIZED (
      SELECT clock_timestamp() AS terminal_at
    ), target_grants AS MATERIALIZED (
      SELECT grant_row.id, grant_row.membership_source_id,
        COALESCE(grant_row.revoked_at, boundary.terminal_at) AS terminal_at
      FROM membership_grants grant_row
      CROSS JOIN boundary
      WHERE grant_row.user_id = ${userId}
        AND (grant_row.revoked_at IS NULL
          OR EXISTS (SELECT 1 FROM membership_grant_activation_periods activation
            WHERE activation.membership_grant_id = grant_row.id AND activation.ended_at IS NULL)
          OR EXISTS (SELECT 1 FROM membership_source_states state
            WHERE state.membership_source_id = grant_row.membership_source_id
              AND state.cancelled_at IS NULL AND state.expired_at IS NULL))
      -- lock-reason: prevents: locking source state before its grant and deadlocking; writer: staff grant revocation.
      ORDER BY grant_row.id LIMIT ${batchSize} FOR UPDATE OF grant_row
    ), revoked_grants AS (
      UPDATE membership_grants grant_row
      SET revoked_at = target.terminal_at,
        revoked_by_id = ${DELETED_USER_ID},
        revocation_reason = 'account_hard_deleted'
      FROM target_grants target
      WHERE grant_row.id = target.id AND grant_row.revoked_at IS NULL
      RETURNING grant_row.id
    ), closed_activations AS (
      UPDATE membership_grant_activation_periods activation
      SET ended_at = GREATEST(activation.started_at, target.terminal_at)
      FROM target_grants target
      WHERE activation.membership_grant_id = target.id AND activation.ended_at IS NULL
      RETURNING activation.id
    )
    , closed_states AS (UPDATE membership_source_states source_state
    SET cancelled_at = GREATEST(source_state.effective_at, target.terminal_at),
      expired_at = NULL, past_due_at = NULL, paused_at = NULL,
      should_auto_renew = false
    FROM target_grants target
    WHERE source_state.membership_source_id = target.membership_source_id
      AND source_state.cancelled_at IS NULL AND source_state.expired_at IS NULL
      RETURNING source_state.membership_source_id)
    SELECT id FROM target_grants
  `)
  return rows.length
}
