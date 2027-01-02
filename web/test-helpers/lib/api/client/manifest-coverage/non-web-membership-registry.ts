import type { ManifestEndpoint } from './endpoint-registry'
import {
  createMembershipPurchaseIntent,
  fetchPlans,
  grantMembership,
} from '../../../../../lib/api/client/memberships'

type EndpointFromClientHelper = (callHelper: () => unknown) => ManifestEndpoint

export function createNonWebMembershipEndpointRegistry(
  endpointFromClientHelper: EndpointFromClientHelper,
): Record<string, ManifestEndpoint> {
  return {
    'native.memberships.plans.default': endpointFromClientHelper(() => fetchPlans()),
    'native.memberships.me.default': { method: 'GET', path: '/api/v1/memberships/me' },
    'native.memberships.me.lifecycle.default': { method: 'GET', path: '/api/v1/memberships/me' },
    'native.memberships.microsoft.service-tickets.default': {
      method: 'POST',
      path: '/api/v1/memberships/microsoft-store/service-tickets',
      requestBody: {},
    },
    'native.memberships.purchase-intent.apple.default': endpointFromClientHelper(() =>
      createMembershipPurchaseIntent(
        'apple_app_store',
        '00000000-0000-7000-8000-000000000701',
        '00000000-0000-7000-8000-000000000803',
      ),
    ),
    'native.memberships.plans.macos': endpointFromClientHelper(() => fetchPlans()),
    'native.memberships.purchase-intent.apple.macos': endpointFromClientHelper(() =>
      createMembershipPurchaseIntent(
        'apple_app_store',
        '00000000-0000-7000-8000-000000000701',
        '00000000-0000-7000-8000-000000000827',
      ),
    ),
    'native.memberships.purchase-intent.google.default': endpointFromClientHelper(() =>
      createMembershipPurchaseIntent(
        'google_play',
        '00000000-0000-7000-8000-000000000701',
        '00000000-0000-7000-8000-000000000804',
      ),
    ),
    'native.memberships.purchase-intent.google.upgrade': endpointFromClientHelper(() =>
      createMembershipPurchaseIntent(
        'google_play',
        '00000000-0000-7000-8000-000000000702',
        '00000000-0000-7000-8000-000000000821',
      ),
    ),
    'native.memberships.purchase-intent.google.downgrade': endpointFromClientHelper(() =>
      createMembershipPurchaseIntent(
        'google_play',
        '00000000-0000-7000-8000-000000000701',
        '00000000-0000-7000-8000-000000000822',
      ),
    ),
    'native.memberships.purchase-intent.microsoft.default': endpointFromClientHelper(() =>
      createMembershipPurchaseIntent(
        'microsoft_store',
        '00000000-0000-7000-8000-000000000703',
        '00000000-0000-7000-8000-000000000805',
      ),
    ),
    'native.memberships.purchase-intent.stripe.default': endpointFromClientHelper(() =>
      createMembershipPurchaseIntent(
        'stripe',
        '00000000-0000-7000-8000-000000000701',
        '00000000-0000-7000-8000-000000000806',
      ),
    ),
    'native.memberships.purchase-intent.conflict.default': endpointFromClientHelper(() =>
      createMembershipPurchaseIntent(
        'apple_app_store',
        '00000000-0000-7000-8000-000000000701',
        '00000000-0000-7000-8000-000000000811',
      ),
    ),
    'native.memberships.verification.pending.default': {
      method: 'POST',
      path: '/api/v1/membership-verifications',
      requestBody: {
        provider: 'apple_app_store',
        purchase_intent_id: '00000000-0000-7000-8000-000000000803',
        idempotency_key: '00000000-0000-7000-8000-000000000807',
        evidence: { signed_transaction_info: 'fixture-signed-transaction' },
      },
    },
    'native.memberships.verification.pending.google': {
      method: 'POST',
      path: '/api/v1/membership-verifications',
      requestBody: {
        provider: 'google_play',
        purchase_intent_id: '00000000-0000-7000-8000-000000000804',
        idempotency_key: '00000000-0000-7000-8000-000000000824',
        evidence: { purchase_token: 'fixture-play-purchase-token' },
      },
    },
    'native.memberships.verification.pending.microsoft': {
      method: 'POST',
      path: '/api/v1/membership-verifications',
      requestBody: {
        provider: 'microsoft_store',
        purchase_intent_id: '00000000-0000-7000-8000-000000000805',
        idempotency_key: '00000000-0000-7000-8000-000000000825',
        evidence: {
          collections_store_id_key: 'fixture-collections-store-id-key',
          purchase_store_id_key: 'fixture-purchase-store-id-key',
          publisher_user_id: '00000000-0000-7000-8000-000000000001',
          product_id: '9NBLGGH4V0Q1',
          sku_id: '0010',
        },
      },
    },
    'native.memberships.verification-status.pending.default': {
      method: 'GET',
      path: '/api/v1/membership-verifications/00000000-0000-7000-8000-000000000807',
    },
    'native.memberships.verification-status.verified.default': {
      method: 'GET',
      path: '/api/v1/membership-verifications/00000000-0000-7000-8000-000000000808',
    },
    'native.memberships.verification-status.conflict.default': {
      method: 'GET',
      path: '/api/v1/membership-verifications/00000000-0000-7000-8000-000000000809',
    },
    'native.memberships.verification-status.rejected.default': {
      method: 'GET',
      path: '/api/v1/membership-verifications/00000000-0000-7000-8000-000000000810',
    },
    'native.memberships.grant.default': endpointFromClientHelper(() =>
      grantMembership(
        '00000000-0000-7000-8000-000000000003',
        'plus',
        '00000000-0000-7000-8000-000000000701',
        30,
      ),
    ),
    'native.memberships.grant.delete.default': {
      method: 'DELETE',
      path: '/api/v1/membership-grants/00000000-0000-7000-8000-000000000802',
      requestBody: { reason: 'Incorrect grant' },
    },
  }
}
