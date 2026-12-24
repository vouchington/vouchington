import { beginTransaction } from '@data-stores/psql'
import createError from 'http-errors'
import sql from 'sql-template-strings'
import { recordMembershipChange } from '../changes.mts'
import type { RefundClosureReason } from './types.mts'

/**
 * Closes one administrator refund that was settled, or given up on, outside the app. It never calls
 * the provider, so it cannot refund twice. The single guarded update decides a race with a
 * reconcile that succeeds at the same moment: exactly one of them completes the operation.
 */
export async function closeAdministratorRefundOperation(options: {
  operationId: string
  closedById: string
  reason: RefundClosureReason
}): Promise<void> {
  await using transaction = await beginTransaction()
  const { rows } = await transaction<{
    membershipId: string
    membershipSourceId: string
    userId: string
  }>(sql`/* closeAdministratorRefundOperation */
    UPDATE membership_operations operation
    SET completed_at = clock_timestamp(), failed_at = NULL, failure_message = NULL
    FROM membership_administrator_refund_operation_requests request
    INNER JOIN memberships membership ON membership.id = request.membership_id
    WHERE operation.id = ${options.operationId}
      AND request.membership_operation_id = operation.id
      AND operation.operation_kind = 'administrator_refund' AND operation.completed_at IS NULL
    RETURNING request.membership_id AS "membershipId",
      operation.membership_source_id AS "membershipSourceId", membership.user_id AS "userId"
  `)
  const closed = rows[0]
  if (!closed) {
    const { rows: existing } = await transaction(sql`/* closeAdministratorRefundOperation.find */
      SELECT id FROM membership_operations
      WHERE id = ${options.operationId} AND operation_kind = 'administrator_refund'
    `)
    if (existing.length === 0) throw createError(404, 'Refund operation not found')
    throw createError(409, 'Refund operation is already complete')
  }
  await recordMembershipChange({
    ...closed,
    changeType: 'refund',
    changedById: options.closedById,
    note: `Refund operation ${options.operationId} closed as resolved elsewhere: ${options.reason}`,
    query: transaction,
  })
  await transaction.commit()
}
