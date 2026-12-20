import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import type { RefundReconciliationDispatchCursor } from '@queues/memberships/types'
import sql from 'sql-template-strings'
import type { RefundReconciliationDispatch } from './types.mts'
import { getMembershipWorkLimit, membershipAdditionalWorkMaxValues } from '../work-limits.mts'

type DispatchRow = {
  dispatches: RefundReconciliationDispatch[]
  next: RefundReconciliationDispatchCursor | null
}

/** Claims one bounded page in due order. Child jobs carry the operation and lease IDs. */
export async function dispatchDueRefundReconciliations(
  limit = getMembershipWorkLimit('refund_reconciliation_batch_size'),
  cursor?: RefundReconciliationDispatchCursor,
  { query }: { query?: TransactionQuery } = {},
): Promise<DispatchRow> {
  const batchSize = Math.min(limit, getMembershipWorkLimit('refund_reconciliation_batch_size'))
  const inspectedRows = getMembershipWorkLimit('refund_reconciliation_inspected_rows')
  const statement = sql`/* dispatchDueRefundReconciliations */
    -- no-mistakes-bound postgres-bounded-statements rows<=5000: LEAST caps the due index walk and both updates follow primary keys from the limited claim batch.
    WITH bounds AS (
      SELECT COALESCE(${cursor?.through ?? null}::timestamptz, statement_timestamp()) AS through
    ), inspected AS (
      SELECT work.membership_operation_id AS id, work.available_at, work.lease_token, work.lease_expires_at,
        row_number() OVER (ORDER BY work.available_at, work.membership_operation_id) AS position
      FROM membership_operation_execution_work_items work
      WHERE work.available_at <= (SELECT through FROM bounds)
        AND (work.available_at, work.membership_operation_id) >
          (COALESCE(${cursor?.availableAt ?? null}::timestamptz, '-infinity'),
           COALESCE(${cursor?.operationId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'))
      ORDER BY work.available_at, work.membership_operation_id
      -- Plan the walk as a bounded page even when the custom plan knows the configured budget.
      LIMIT LEAST((SELECT ${inspectedRows}::int), ${membershipAdditionalWorkMaxValues.refund_reconciliation_inspected_rows}::int)
    ), available AS (
      SELECT inspected.id, inspected.position
      FROM inspected
      WHERE inspected.lease_token IS NULL OR inspected.lease_expires_at <= (SELECT through FROM bounds)
    ), due AS (
      SELECT operation.id, available.position
      FROM membership_operations operation
      JOIN available ON available.id = operation.id
      WHERE operation.id = ANY(ARRAY(SELECT id FROM available))
        AND operation.completed_at IS NULL AND operation.operation_kind = 'administrator_refund'
      ORDER BY available.position LIMIT ${batchSize}::int
      FOR UPDATE OF operation SKIP LOCKED
    ), claimed AS (
      UPDATE membership_operation_execution_work_items work
      SET lease_token = uuidv7(), leased_at = clock_timestamp(),
        lease_expires_at = clock_timestamp() + INTERVAL '5 minutes', attempt_count = attempt_count + 1
      WHERE work.membership_operation_id = ANY(ARRAY(SELECT id FROM due))
        AND work.available_at <= (SELECT through FROM bounds)
        AND (work.lease_token IS NULL OR work.lease_expires_at <= clock_timestamp())
      RETURNING work.membership_operation_id, work.lease_token
    ), updated AS (
      UPDATE membership_operations operation SET failed_at = NULL, failure_message = NULL,
        reconciliation_attempt_ordinal = reconciliation_attempt_ordinal + 1
      WHERE operation.id = ANY(ARRAY(SELECT membership_operation_id FROM claimed))
      RETURNING operation.id
    ), page AS (
      SELECT CASE
        WHEN (SELECT count(*) FROM due) = ${batchSize}::int THEN (SELECT max(position) FROM due)
        WHEN (SELECT count(*) FROM inspected) = ${inspectedRows}::int THEN ${inspectedRows}::bigint
      END AS position, bounds.through
      FROM bounds
    )
    SELECT COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', updated.id, 'leaseToken', claimed.lease_token))
      FROM updated JOIN claimed ON claimed.membership_operation_id = updated.id
    ), '[]'::jsonb) AS dispatches, (
      SELECT jsonb_build_object('availableAt', inspected.available_at::text,
        'operationId', inspected.id, 'through', page.through::text)
      FROM inspected WHERE inspected.position = page.position
    ) AS next
    FROM page
  `
  return runWithTransaction(query, async (transaction: TransactionQuery) => {
    // lock-reason: prevents: dispatching work during refund completion or taking the work row before its operation; writer: dispatchDueRefundReconciliations vs completeRefundReconciliation
    const { rows } = await transaction<DispatchRow>(statement)
    return rows[0]!
  })
}
