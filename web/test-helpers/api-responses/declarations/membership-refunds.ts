import webMembershipsRefundCompleted from '../../../../api-fixtures/v1/responses/web.memberships.refund.completed.json'
import webMembershipsRefundReconciling from '../../../../api-fixtures/v1/responses/web.memberships.refund.reconciling.json'
import webMembershipsRefundableChargesDefault from '../../../../api-fixtures/v1/responses/web.memberships.refundable-charges.default.json'
import webMembershipsRefundableChargesUnavailable from '../../../../api-fixtures/v1/responses/web.memberships.refundable-charges.unavailable.json'
import type {
  MembershipRefundResponseBody,
  RefundableChargesResponseBody,
} from '@/types/api-responses'
import { defineWebApiFixture, type WebApiFixtureDeclaration } from './declaration'

export const MEMBERSHIP_REFUND_DECLARATIONS = [
  defineWebApiFixture<RefundableChargesResponseBody>()(
    'web.memberships.refundable-charges.default',
    webMembershipsRefundableChargesDefault,
    context =>
      context.client.memberships.fetchRefundableCharges('019fafb8-a44c-73e2-890a-497ff3dd27a6'),
  ),
  defineWebApiFixture<RefundableChargesResponseBody>()(
    'web.memberships.refundable-charges.unavailable',
    webMembershipsRefundableChargesUnavailable,
    context =>
      context.client.memberships.fetchRefundableCharges('019fafb8-a44c-73e2-890a-497ff3dd27a6'),
  ),
  defineWebApiFixture<MembershipRefundResponseBody>()(
    'web.memberships.refund.completed',
    webMembershipsRefundCompleted,
    context =>
      context.client.memberships.createMembershipRefund({
        cancel: false,
        charge_id: 'ch_fixture_refund',
        idempotency_key: '00000000-0000-7000-8000-000000000901',
        invoice_id: 'in_fixture_refund',
        reason: 'goodwill',
        user_id: '019fafb8-a44c-73e2-890a-497ff3dd27a6',
      }),
  ),
  defineWebApiFixture<MembershipRefundResponseBody>()(
    'web.memberships.refund.reconciling',
    webMembershipsRefundReconciling,
    context =>
      context.client.memberships.createMembershipRefund({
        cancel: false,
        charge_id: 'ch_fixture_refund',
        idempotency_key: '00000000-0000-7000-8000-000000000901',
        invoice_id: 'in_fixture_refund',
        reason: 'goodwill',
        user_id: '019fafb8-a44c-73e2-890a-497ff3dd27a6',
      }),
  ),
] as const satisfies readonly WebApiFixtureDeclaration<string, unknown>[]
