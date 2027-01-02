import { predecessorIssue } from './predecessor-issue.mts'
import { responseBody } from './static-response-bodies.mts'
import type { ApiFixtureCase } from './types.mts'

// These placeholders describe the evidence submitted for each purchase intent.
// The 202 response acknowledges submission, not a successful store verification.
const submissions = [
  {
    id: 'native.memberships.verification.pending.default',
    requestBody: {
      provider: 'apple_app_store',
      application_id: 'ai.voucha.ios',
      purchase_intent_id: '00000000-0000-7000-8000-000000000803',
      idempotency_key: '00000000-0000-7000-8000-000000000807',
      evidence: { signed_transaction_info: 'fixture-signed-transaction' },
    },
  },
  {
    id: 'native.memberships.verification.pending.google',
    requestBody: {
      provider: 'google_play',
      purchase_intent_id: '00000000-0000-7000-8000-000000000804',
      idempotency_key: '00000000-0000-7000-8000-000000000824',
      evidence: { purchase_token: 'fixture-play-purchase-token' },
    },
  },
  {
    id: 'native.memberships.verification.pending.microsoft',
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
]

export const nativeMembershipVerificationCases = submissions.map(
  ({ id, requestBody }): ApiFixtureCase => ({
    id,
    requestBody,
    method: 'POST',
    path: '/api/v1/membership-verifications',
    route: { routeTemplate: '/api/v1/membership-verifications' },
    auth: 'fixture-user',
    status: 202,
    body: responseBody(id),
    consumers: [],
    migratedFrom: [predecessorIssue(7880)],
  }),
)
