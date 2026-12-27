import { getMembershipWorkLimit } from './work-limits.mts'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { MembershipPurchaseProvider } from './purchase-intent-launches.mts'
import type {
  MembershipVerificationReasonCode,
  MembershipVerificationStatus,
} from './verification-contract.mts'

export async function getMembershipPendingState(userId: string) {
  const verificationPageSize = getMembershipWorkLimit('pending_verifications_page_size')
  const operationPageSize = getMembershipWorkLimit('pending_operations_page_size')
  const [grantResult, verificationResult, operationResult] = await Promise.all([
    read<{ count: string }>(sql`/* getMembershipPendingState.grants */
      SELECT COUNT(*)::text AS count FROM membership_grants grant_row
      WHERE grant_row.user_id = ${userId} AND grant_row.revoked_at IS NULL
        AND fn_membership_grant_remaining_duration(grant_row.id) > INTERVAL '0'
        AND NOT EXISTS (
          SELECT 1 FROM membership_grant_activation_periods period
          WHERE period.membership_grant_id = grant_row.id AND period.ended_at IS NULL
        )`),
    read<{
      id: string
      provider: MembershipPurchaseProvider
      status: MembershipVerificationStatus
      reason_code: MembershipVerificationReasonCode | null
    }>(sql`/* getMembershipPendingState.verifications */
      SELECT verification.id, provider_context.provider,
        CASE
          WHEN verified_at IS NOT NULL THEN 'verified'
          WHEN conflicted_at IS NOT NULL THEN 'conflict'
          WHEN rejected_at IS NOT NULL THEN 'rejected'
          ELSE 'pending'
        END AS status,
        result_code AS reason_code
      FROM membership_verifications verification
      INNER JOIN membership_provider_contexts provider_context ON provider_context.id = verification.membership_provider_context_id
      WHERE user_id = ${userId}
      ORDER BY verification.id DESC
      LIMIT ${verificationPageSize}`),
    read<{
      id: string
      provider: MembershipPurchaseProvider
      kind:
        | 'cancel_source'
        | 'automatic_refund'
        | 'administrator_refund'
        | 'ineligible_purchase_reversal'
        | 'collision_resolution'
      status: 'pending' | 'failed'
    }>(sql`/* getMembershipPendingState.operations */
      WITH member_operations AS MATERIALIZED (
        SELECT operation.id, operation.membership_provider_context_id,
          operation.operation_kind, operation.failed_at
        FROM membership_sources source
        -- A source's older operations cannot outrank its own first page in the member-wide page.
        CROSS JOIN LATERAL (
          SELECT pending.id, pending.membership_provider_context_id,
            pending.operation_kind, pending.failed_at
          FROM membership_operations pending
          WHERE pending.membership_source_id = source.id AND pending.completed_at IS NULL
          ORDER BY pending.id DESC
          LIMIT ${operationPageSize}
        ) operation
        WHERE source.user_id = ${userId}
        ORDER BY operation.id DESC
        LIMIT ${operationPageSize}
      )
      SELECT operation.id, provider_context.provider, operation.operation_kind AS kind,
        CASE
          -- failed_at is only the last attempt: this refund is retried until it completes.
          WHEN operation.operation_kind = 'administrator_refund' THEN 'pending'
          WHEN operation.failed_at IS NULL THEN 'pending'
          ELSE 'failed'
        END AS status
      FROM member_operations operation
      INNER JOIN membership_provider_contexts provider_context
        ON provider_context.id = operation.membership_provider_context_id
      ORDER BY operation.id DESC
      LIMIT ${operationPageSize}`),
  ])
  return {
    grants: Number(grantResult.rows[0]?.count ?? 0),
    verifications: verificationResult.rows,
    financial_operations: operationResult.rows,
  }
}
