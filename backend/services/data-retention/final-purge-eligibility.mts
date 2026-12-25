import type { QueryExecutor } from '@data-stores/psql'

export async function isEligibleSoftDeletedUserForFinalPurge(
  query: QueryExecutor,
  targetId: string,
  cutoffDate: Date,
  lowerBoundDate?: Date,
): Promise<boolean> {
  // Grant mutations write entitlement effects with a users FK. Check eligibility without
  // prelocking that parent before cleanup writes the grants; DELETE takes the user lock last.
  const { rows } = await query<{ id: string }>(
    `/* cleanupSoftDeletedUserBatch: check target */
      SELECT id FROM users
      WHERE id = $1 AND deleted_at < $2
        AND ($3::timestamptz IS NULL OR deleted_at >= $3)
        AND NOT EXISTS (
          SELECT 1 FROM user_deletion_requests
          WHERE user_id = users.id AND completed_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1
          FROM membership_administrator_refund_operation_requests refund_request
          INNER JOIN membership_operations operation
            ON operation.id = refund_request.membership_operation_id
          INNER JOIN membership_lineage_bindings binding
            ON binding.id = operation.membership_lineage_binding_id
          WHERE binding.user_id = users.id AND operation.completed_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM user_legal_preservation_holds preservation_hold
          WHERE preservation_hold.account_user_id = users.id
            AND preservation_hold.released_at IS NULL
        )`,
    [targetId, cutoffDate, lowerBoundDate ?? null],
  )
  return rows.length > 0
}
