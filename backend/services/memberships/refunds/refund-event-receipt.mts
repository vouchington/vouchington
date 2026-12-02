import { beginTransaction } from '@data-stores/psql'
import { isUuid } from '@vouchington/utils/validation'
import sql from 'sql-template-strings'
import { getOrCreateProviderContextId } from '../provider-context.mts'
import type { MembershipRefund } from '../types.mts'

export async function recordMembershipRefundEvent(options: {
  membershipId: string
  membershipSourceId: string
  userId: string
  stripeRefundId: string
  stripeChargeId: string
  stripePaymentIntentId: string | null | undefined
  amount: MembershipRefund['amount']
  stripeEventId: string
  stripeRefundMetadata?: Record<string, string> | null
  providerApplicationId?: string
  providerEnvironment?: 'test' | 'production'
}): Promise<{ operationIds: string[] }> {
  const operationId = options.stripeRefundMetadata?.membership_refund_operation_id
  const attemptId = options.stripeRefundMetadata?.membership_refund_attempt_id
  const canMatchReconciliationAttempt =
    !!operationId && !!attemptId && isUuid(operationId) && isUuid(attemptId)
  await using transaction = await beginTransaction()
  const providerContextId = await getOrCreateProviderContextId(
    {
      provider: 'stripe',
      environment: options.providerEnvironment ?? 'production',
      applicationId: options.providerApplicationId ?? 'voucha-web',
    },
    transaction,
  )
  if (!canMatchReconciliationAttempt) {
    await transaction(sql`/* recordMembershipRefundEvent:unlinkedReceipt */
      INSERT INTO membership_refunds (
        membership_id, membership_source_id, user_id, stripe_refund_id, stripe_charge_id,
        stripe_payment_intent_id, amount_minor_units, currency_code, reason, has_revoked_access,
        issued_by_id, source, stripe_event_id
      ) SELECT
        ${options.membershipId}, source.id, ${options.userId}, ${options.stripeRefundId},
        ${options.stripeChargeId}, ${options.stripePaymentIntentId ?? null},
        ${options.amount.amount}, ${options.amount.currency}, 'other', FALSE, NULL,
        'stripe_dashboard', ${options.stripeEventId}
      FROM membership_sources source
      WHERE source.id = ${options.membershipSourceId}
        AND (
          source.user_id = ${options.userId}
          OR EXISTS (
            SELECT 1 FROM membership_refund_attributions attribution
            JOIN membership_lineage_bindings binding ON binding.id = attribution.membership_lineage_binding_id
            WHERE binding.membership_provider_lineage_id = source.membership_provider_lineage_id
              AND source.source_kind = 'direct'
              AND attribution.membership_id = ${options.membershipId}
              AND attribution.user_id = ${options.userId}
          )
        )
      ON CONFLICT (stripe_refund_id) DO NOTHING
    `)
    await transaction.commit()
    return { operationIds: [] }
  }
  const { rows } = await transaction(sql`/* recordMembershipRefundEvent */
    WITH receipt AS (
      INSERT INTO membership_refunds (
      membership_id, membership_source_id, user_id, stripe_refund_id, stripe_charge_id,
      stripe_payment_intent_id,
      amount_minor_units, currency_code, reason, has_revoked_access, issued_by_id, source, stripe_event_id
    ) SELECT
      ${options.membershipId}, source.id, ${options.userId},
      ${options.stripeRefundId} AS stripe_refund_id, ${options.stripeChargeId},
      ${options.stripePaymentIntentId ?? null}, ${options.amount.amount}, ${options.amount.currency},
      'other', false, NULL, 'stripe_dashboard', ${options.stripeEventId}
    FROM membership_sources source
    WHERE source.id = ${options.membershipSourceId}
      AND (
        source.user_id = ${options.userId}
        OR EXISTS (
          SELECT 1
          FROM membership_refund_attributions attribution
          JOIN membership_lineage_bindings binding ON binding.id = attribution.membership_lineage_binding_id
          WHERE binding.membership_provider_lineage_id = source.membership_provider_lineage_id
            AND source.source_kind = 'direct'
            AND attribution.membership_id = ${options.membershipId}
            AND attribution.user_id = ${options.userId}
        )
      )
    ORDER BY stripe_refund_id ASC NULLS LAST
    ON CONFLICT (stripe_refund_id) DO NOTHING
      RETURNING stripe_refund_id, stripe_charge_id, stripe_payment_intent_id,
        amount_minor_units, currency_code
    ), persisted_receipt AS (
      SELECT stripe_refund_id, stripe_charge_id, stripe_payment_intent_id,
        amount_minor_units, currency_code
      FROM receipt
      UNION ALL
      SELECT stripe_refund_id, stripe_charge_id, stripe_payment_intent_id,
        amount_minor_units, currency_code
      FROM membership_refunds
      WHERE stripe_refund_id = ${options.stripeRefundId}
        AND NOT EXISTS (SELECT 1 FROM receipt)
    ), matched_attempt_target AS (
      SELECT attempt.id AS attempt_id, receipt.stripe_refund_id
      FROM persisted_receipt receipt,
        membership_refund_operation_attempts attempt,
        membership_operations operation,
        membership_administrator_refund_operation_requests request
      WHERE (attempt.id = ${attemptId} OR attempt.provider_request_original_attempt_id = ${attemptId})
        AND attempt.rejected_at IS NULL
        AND attempt.membership_operation_id = ${operationId}
        AND operation.id = attempt.membership_operation_id
        AND request.membership_operation_id = operation.id
        AND (
          attempt.provider_refund_id IS NULL
          OR attempt.provider_refund_id = receipt.stripe_refund_id
        )
        AND attempt.membership_provider_context_id = ${providerContextId}::UUID
        AND operation.membership_provider_context_id = attempt.membership_provider_context_id
        AND operation.operation_kind = 'administrator_refund'
        AND attempt.amount_minor_units = receipt.amount_minor_units
        AND attempt.currency_code::text = receipt.currency_code
        AND request.amount_minor_units = receipt.amount_minor_units
        AND request.currency_code::text = receipt.currency_code
        AND operation.provider_payment_reference IN (
          receipt.stripe_charge_id, receipt.stripe_payment_intent_id
        )
      ORDER BY attempt.attempt_ordinal DESC
      LIMIT 1
    ), matched_attempt AS (
      UPDATE membership_refund_operation_attempts attempt
      SET provider_refund_id = target.stripe_refund_id
      FROM matched_attempt_target target
      WHERE attempt.id = target.attempt_id
      RETURNING attempt.membership_operation_id
    ), woken_operation AS (
      UPDATE membership_operation_execution_work_items work
      SET available_at = clock_timestamp()
      FROM matched_attempt
      WHERE work.membership_operation_id = matched_attempt.membership_operation_id
      RETURNING work.membership_operation_id AS id
    )
    SELECT id FROM woken_operation
  `)
  await transaction.commit()
  return { operationIds: rows.map(row => (row as { id: string }).id) }
}
