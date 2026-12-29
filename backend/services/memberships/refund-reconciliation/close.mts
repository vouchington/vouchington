import { isCurrencyCode } from '@ts-shared/money'
import { parsePostgresMoneyAmount } from '@vouchington/utils/money'
import { beginTransaction, write } from '@data-stores/psql'
import createError from 'http-errors'
import sql from 'sql-template-strings'
import { recordMembershipChange } from '../changes.mts'
import type { RefundClosureReason } from './types.mts'

/**
 * Closes one administrator refund that was settled, or given up on, outside the app. It never calls
 * the provider. It refuses while an attempt holds a live lease, because that attempt may be about to
 * call the provider. A cancellation requested with the refund is dropped, and the history says so.
 */
export async function closeAdministratorRefundOperation(options: {
  operationId: string
  closedById: string
  reason: RefundClosureReason
}): Promise<void> {
  await using transaction = await beginTransaction()
  // The ledger only lets a leased operation complete, so the close takes the lease itself. The
  // guard on the lease is atomic. No operation lock comes first, so a claim of the same due
  // operation can deadlock with a close; PostgreSQL then aborts one, and the administrator retries
  // the close or the dispatcher retries the claim.
  const { rows: leased } = await transaction(sql`/* closeAdministratorRefundOperation.takeLease */
    UPDATE membership_operation_execution_work_items work
    SET lease_token = uuidv7(), leased_at = clock_timestamp(),
      lease_expires_at = clock_timestamp() + INTERVAL '5 minutes'
    FROM membership_operations operation
    WHERE work.membership_operation_id = ${options.operationId}
      AND operation.id = work.membership_operation_id
      AND operation.operation_kind = 'administrator_refund' AND operation.completed_at IS NULL
      AND (work.lease_token IS NULL OR work.lease_expires_at <= clock_timestamp())
    RETURNING work.membership_operation_id
  `)
  if (leased.length === 0) {
    const { rows: existing } = await transaction<{
      completed: boolean
    }>(sql`/* closeAdministratorRefundOperation.find */
      SELECT completed_at IS NOT NULL AS completed FROM membership_operations
      WHERE id = ${options.operationId} AND operation_kind = 'administrator_refund'
    `)
    if (!existing[0])
      throw createError(404, 'Refund operation not found', { code: 'MEMBERSHIP_REFUND_NOT_FOUND' })
    if (existing[0].completed)
      throw createError(409, 'Refund operation is already complete', {
        code: 'MEMBERSHIP_REFUND_COMPLETE',
      })
    throw createError(409, 'A refund attempt is in progress; try again in a few minutes', {
      code: 'MEMBERSHIP_REFUND_BUSY',
    })
  }
  const { rows } = await transaction<{
    cancelRequested: boolean
    membershipId: string
    membershipSourceId: string
    userId: string
  }>(sql`/* closeAdministratorRefundOperation */
    UPDATE membership_operations operation
    SET completed_at = clock_timestamp(), administrator_closed_at = clock_timestamp(),
      failed_at = NULL, failure_message = NULL
    FROM membership_administrator_refund_operation_requests request
    INNER JOIN memberships membership ON membership.id = request.membership_id
    WHERE operation.id = ${options.operationId}
      AND request.membership_operation_id = operation.id
      AND operation.operation_kind = 'administrator_refund' AND operation.completed_at IS NULL
    RETURNING request.is_cancel_requested AS "cancelRequested",
      request.membership_id AS "membershipId",
      operation.membership_source_id AS "membershipSourceId", membership.user_id AS "userId"
  `)
  const closed = rows[0]
  if (!closed)
    throw createError(409, 'Refund operation is already complete', {
      code: 'MEMBERSHIP_REFUND_COMPLETE',
    })
  const { cancelRequested, ...change } = closed
  await recordMembershipChange({
    ...change,
    changeType: 'refund',
    changedById: options.closedById,
    note: `Refund operation ${options.operationId} closed as resolved elsewhere: ${options.reason}${
      cancelRequested ? '. The requested subscription cancellation was not confirmed.' : ''
    }`,
    query: transaction,
  })
  await transaction.commit()
}

export async function listOpenAdministratorRefunds(userId: string) {
  const { rows } = await write<{
    id: string
    requested_at: Date
    cancellation_pending: boolean
    stopped: boolean
    amount_minor_units: string
    currency: string
  }>(sql`/* listOpenAdministratorRefunds */
    SELECT operation.id, operation.requested_at,
      request.is_cancel_requested AND receipt.has_revoked_access IS NOT TRUE AS cancellation_pending,
      work.available_at = 'infinity' AS stopped,
      request.amount_minor_units::text AS amount_minor_units, request.currency_code AS currency
    FROM memberships membership
    JOIN membership_administrator_refund_operation_requests request ON request.membership_id = membership.id
    JOIN membership_operations operation ON operation.id = request.membership_operation_id
    JOIN membership_operation_execution_work_items work ON work.membership_operation_id = operation.id
    LEFT JOIN membership_refunds receipt ON receipt.membership_operation_id = operation.id
    WHERE membership.user_id = ${userId} AND operation.completed_at IS NULL
      AND operation.operation_kind = 'administrator_refund'
    ORDER BY stopped DESC, operation.id
    LIMIT 50
  `)
  return rows.map(({ amount_minor_units, currency, requested_at, ...operation }) => {
    if (!isCurrencyCode(currency)) throw new Error('Invalid refund currency')
    return {
      ...operation,
      requested_at: requested_at.toISOString(),
      amount: { amount: parsePostgresMoneyAmount(amount_minor_units), currency },
    }
  })
}
