import { expect } from 'vitest'

// Check the primary collection on the profiled response. Sidecars can be populated
// even when the handler skipped hydration for an empty page.
const collections: Record<string, string> = {
  '/api/v1/communities': 'results',
  '/api/v1/communities/:idOrSlug/application-questions': 'questions',
  '/api/v1/communities/:idOrSlug/list-items/domains': 'results',
  '/api/v1/communities/:idOrSlug/list-items/posts': 'results',
  '/api/v1/communities/:idOrSlug/list-items/rss-feeds': 'results',
  '/api/v1/communities/:idOrSlug/list-items/topics': 'results',
  '/api/v1/communities/:idOrSlug/list-items/urls': 'results',
  '/api/v1/communities/:idOrSlug/members': 'results',
  '/api/v1/communities/:idOrSlug/news': 'results',
  '/api/v1/communities/:idOrSlug/pinned-posts': 'pinned_posts',
  '/api/v1/communities/:idOrSlug/posts': 'results',
  '/api/v1/countries': 'results',
  '/api/v1/curated-aside-items': 'curated_aside_items',
  '/api/v1/currencies': 'results',
  '/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType': 'results',
  '/api/v1/fediverse/instances': 'results',
  '/api/v1/hostnames': 'results',
  '/api/v1/lists/:id/items': 'results',
  '/api/v1/memberships/plans': 'products',
  '/api/v1/posts': 'results',
  '/api/v1/posts/:idOrSlug/ancestors': 'results',
  '/api/v1/posts/:idOrSlug/descendants': 'results',
  '/api/v1/posts/:idOrSlug/images': 'images',
  '/api/v1/referral-link-validations': 'results',
  '/api/v1/referral-link-validations/:validationId/rules': 'results',
  '/api/v1/rss-feed-items': 'results',
  '/api/v1/rss-feeds': 'results',
  '/api/v1/scopes': 'scopes',
  '/api/v1/search': 'domains',
  '/api/v1/stories/:id': 'item_ids',
  '/api/v1/topics': 'results',
  '/api/v1/topics/:id/prioritized-referral-links': 'links',
  '/api/v1/topics/:idOrSlug/retailer/countries': 'results',
  '/api/v1/topics/publisher-types': 'publisher_types',
  '/api/v1/trending-topics': 'results',
  '/api/v1/users/:idOrSlug/communities/:listType': 'results',
  '/api/v1/users/:idOrSlug/rss-feeds/:listType': 'results',
  '/api/v1/users/:idOrSlug/topics/:listType': 'results',
  '/api/v1/users/:idOrSlug/users/:listType': 'results',
  '/api/v1/web-search': 'results',
}

export function expectSeededPage(template: string, body: unknown) {
  const field = collections[template]
  if (field) expect(body).toHaveProperty([field, '0'])
}
