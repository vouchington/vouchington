import type { ApiFixtureCase } from './types.mts'

const refundableCharges = {
  method: 'GET',
  path: '/api/v1/memberships/refundable-charges',
  route: { routeTemplate: '/api/v1/memberships/refundable-charges' },
  query: { user_id: '019fafb8-a44c-73e2-890a-497ff3dd27a6' },
  auth: 'fixture-admin',
  status: 200,
  migratedFrom: [
    'backend/api/v1/memberships/refundable-charges.mts',
    'web/lib/api/client/memberships.ts',
  ],
} satisfies Omit<ApiFixtureCase, 'id' | 'body' | 'consumers'>

const operations = [
  {
    id: '019fafb8-a44c-73e2-890a-497ff3dd27a9',
    requested_at: '2026-07-01T12:00:00.000Z',
    stopped: true,
    cancellation_pending: true,
    amount: { amount: 1200, currency: 'usd' },
  },
]

export const webMembershipRefundApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'web.memberships.refundable-charges.default',
    ...refundableCharges,
    body: {
      operations,
      charges: [
        {
          amount: { amount: 1200, currency: 'usd' },
          amount_refunded: { amount: 0, currency: 'usd' },
          charge_id: 'ch_fixture_refund',
          created_at: '2026-07-01T12:00:00.000Z',
          description: 'Membership renewal',
          invoice_id: 'in_fixture_refund',
          payment_intent_id: 'pi_fixture_refund',
        },
      ],
    },
    consumers: ['web', 'swift-ui', 'dotnet-core'],
    pending: true,
  },
  {
    ...refundableCharges,
    id: 'web.memberships.refundable-charges.unavailable',
    body: { operations, charges: [], charges_error_code: 'REFUND_CHARGES_UNAVAILABLE' },
    consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
    pending: true,
  },
  {
    id: 'web.memberships.refund.completed',
    method: 'POST',
    path: '/api/v1/memberships/refunds',
    route: { routeTemplate: '/api/v1/memberships/refunds' },
    backendResponseContractKey: 'POST:/api/v1/memberships/refunds#completed',
    auth: 'fixture-admin',
    status: 201,
    requestBody: {
      user_id: '019fafb8-a44c-73e2-890a-497ff3dd27a6',
      charge_id: 'ch_fixture_refund',
      invoice_id: 'in_fixture_refund',
      reason: 'goodwill',
      cancel: false,
      idempotency_key: '00000000-0000-7000-8000-000000000901',
    },
    body: {
      outcome: 'completed',
      refund: { id: '019fafb8-a44c-73e2-890a-497ff3dd27a8' },
      cancellation_status: 'not_requested',
    },
    consumers: ['web'],
    migratedFrom: ['web/lib/api/client/memberships.ts'],
  },
  {
    id: 'web.memberships.refund.reconciling',
    method: 'POST',
    path: '/api/v1/memberships/refunds',
    route: { routeTemplate: '/api/v1/memberships/refunds' },
    backendResponseContractKey: 'POST:/api/v1/memberships/refunds#reconciling',
    auth: 'fixture-admin',
    status: 202,
    requestBody: {
      user_id: '019fafb8-a44c-73e2-890a-497ff3dd27a6',
      charge_id: 'ch_fixture_refund',
      invoice_id: 'in_fixture_refund',
      reason: 'goodwill',
      cancel: false,
      idempotency_key: '00000000-0000-7000-8000-000000000901',
    },
    body: { outcome: 'reconciling', retry_after_seconds: 300 },
    consumers: ['web'],
    migratedFrom: ['web/lib/api/client/memberships.ts'],
  },
]
