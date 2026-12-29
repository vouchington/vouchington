import type { ManifestEndpoint } from './endpoint-registry'

const path = '/api/v1/admin/membership-stripe-purchase-collision-reviews'
const detail = `${path}/70000000-0000-7000-8000-000000008411`
const disposition = `${detail}/disposition`

export const stripeReviewEndpoints = {
  'native.admin.stripe-reviews.page': { method: 'GET', path, query: { limit: '25' } },
  'native.admin.stripe-reviews.after': {
    method: 'GET',
    path,
    query: {
      limit: '25',
      after:
        'eyJpZCI6IjcwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwODQxMSIsInNjb3BlIjoic3RyaXBlLXB1cmNoYXNlLWNvbGxpc2lvbi1yZXZpZXdzOmlkLWRlc2MifQ',
    },
  },
  'native.admin.stripe-reviews.detail': { method: 'GET', path: detail },
  'native.admin.stripe-reviews.dismiss': { method: 'POST', path: disposition, requestBody: {} },
  'native.admin.stripe-reviews.reversal': {
    method: 'POST',
    path: disposition,
    requestBody: {
      amount: { amount: 1250, currency: 'usd' },
      stripe_price_id: 'price_fixture_pro',
      period_started_at: '2026-11-01T00:00:00Z',
      period_ends_at: '2026-12-01T00:00:00Z',
    },
  },
} satisfies Record<string, ManifestEndpoint>
