import { encodeScopedUuidCursor } from '@modules/pagination'
import type { ApiFixtureCase } from './types.mts'

const path = '/api/v1/admin/membership-stripe-purchase-collision-reviews'
const review = {
  id: '70000000-0000-7000-8000-000000008411',
  membership_source_id: '70000000-0000-7000-8000-000000008412',
  membership_provider_lineage_id: '70000000-0000-7000-8000-000000008413',
  membership_lineage_binding_id: '70000000-0000-7000-8000-000000008414',
  originating_invoice_id: 'in_fixture_collision',
  winning_source_kind: 'family',
  winning_plan: 'pro',
  collision_at: '2026-11-18T12:30:00Z',
  invoice_line_count: 3,
  mapped_membership_line_count: 2,
  created_at: '2026-11-18T12:31:00Z',
}
const cursor = encodeScopedUuidCursor(review.id, 'stripe-purchase-collision-reviews:id-desc')
const common = {
  auth: 'fixture-admin' as const,
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'] as ApiFixtureCase['consumers'],
  pending: true as const,
  status: 200,
  migratedFrom: [
    'backend/api/v1/admin/membership-stripe-purchase-collision-reviews.mts',
    'backend/api/v1/admin/membership-stripe-purchase-collision-reviews.test.mts',
  ],
}
const disposition = {
  ...common,
  method: 'POST' as const,
  path: `${path}/${review.id}/disposition`,
  route: { routeTemplate: `${path}/:id/disposition`, pathParams: { id: review.id } },
}

export const nativeStripeReviewCases: ApiFixtureCase[] = [
  {
    ...common,
    id: 'native.admin.stripe-reviews.page',
    method: 'GET',
    path,
    route: { routeTemplate: path },
    query: { limit: '25' },
    body: {
      results: [review],
      page_info: { has_next_page: true, start_cursor: cursor, end_cursor: cursor },
    },
  },
  {
    ...common,
    id: 'native.admin.stripe-reviews.after',
    method: 'GET',
    path,
    route: { routeTemplate: path },
    query: { limit: '25', after: cursor },
    body: {
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    },
  },
  {
    ...common,
    id: 'native.admin.stripe-reviews.detail',
    method: 'GET',
    path: `${path}/${review.id}`,
    route: { routeTemplate: `${path}/:id`, pathParams: { id: review.id } },
    body: review,
  },
  {
    ...disposition,
    id: 'native.admin.stripe-reviews.dismiss',
    requestBody: {},
    body: { disposed: true, reversal_case_created: false },
  },
  {
    ...disposition,
    id: 'native.admin.stripe-reviews.reversal',
    requestBody: {
      amount: { amount: 1250, currency: 'usd' },
      stripe_price_id: 'price_fixture_pro',
      period_started_at: '2026-11-01T00:00:00Z',
      period_ends_at: '2026-12-01T00:00:00Z',
    },
    body: { disposed: true, reversal_case_created: true },
  },
]
