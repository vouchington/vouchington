import { community, pageInfo, user } from './web-community-data.mts'
import type { ApiFixtureCase } from './types.mts'

// Rows carry only the columns `searchCommunityRestrictions` selects, newest id first.

const restriction = (
  suffix: string,
  overrides: {
    restriction_type: string
    activated_at: string
    expires_at: string | null
    lifted_at: string | null
    reason: string | null
  },
) => ({
  id: `00000000-0000-7000-8000-000000000${suffix}`,
  community_id: community.id,
  activated_by_id: user.id,
  created_at: overrides.activated_at,
  updated_at: overrides.lifted_at ?? overrides.activated_at,
  lifted_by_id: overrides.lifted_at === null ? null : user.id,
  ...overrides,
})

const activeCommunityRestrictions = [
  restriction('702', {
    restriction_type: 'no_links',
    activated_at: '2026-01-04T00:00:00.000Z',
    expires_at: '2099-01-01T00:00:00.000Z',
    lifted_at: null,
    reason: 'Link spam raid',
  }),
  restriction('701', {
    restriction_type: 'require_post_approval',
    activated_at: '2026-01-03T00:00:00.000Z',
    expires_at: null,
    lifted_at: null,
    reason: null,
  }),
]

const pastCommunityRestrictions = [
  // Lifted by a moderator before it was due to expire.
  restriction('602', {
    restriction_type: 'approved_members_only',
    activated_at: '2026-01-02T00:00:00.000Z',
    expires_at: '2026-01-09T00:00:00.000Z',
    lifted_at: '2026-01-03T00:00:00.000Z',
    reason: 'Brigading',
  }),
  // Ran out on its own: nobody lifted it.
  restriction('601', {
    restriction_type: 'no_new_member_posts',
    activated_at: '2026-01-01T00:00:00.000Z',
    expires_at: '2026-01-02T00:00:00.000Z',
    lifted_at: null,
    reason: null,
  }),
]

export const webCommunityRestrictionApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'web.communities.restrictions.active',
    pending: true,
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/restrictions`,
    query: { status: 'active' },
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/restrictions',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      results: activeCommunityRestrictions.map(({ id }) => ({
        __entity_type: 'community_restriction',
        id,
      })),
      page_info: {
        ...pageInfo,
        start_cursor:
          'eyJpZCI6IjAwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDcwMiIsInNjb3BlIjoiY29tbXVuaXR5LXJlc3RyaWN0aW9uczp2MTpjb21tdW5pdHktMTphY3RpdmU6aWQtZGVzYyJ9',
      },
      community_restrictions: Object.fromEntries(
        activeCommunityRestrictions.map(row => [row.id, row]),
      ),
    },
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/restrictions.mts'],
  },
  {
    id: 'web.communities.restrictions.past',
    pending: true,
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/restrictions`,
    query: { status: 'past' },
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/restrictions',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      results: pastCommunityRestrictions.map(({ id }) => ({
        __entity_type: 'community_restriction',
        id,
      })),
      page_info: {
        ...pageInfo,
        start_cursor:
          'eyJpZCI6IjAwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDYwMiIsInNjb3BlIjoiY29tbXVuaXR5LXJlc3RyaWN0aW9uczp2MTpjb21tdW5pdHktMTpwYXN0OmlkLWRlc2MifQ',
      },
      community_restrictions: Object.fromEntries(
        pastCommunityRestrictions.map(row => [row.id, row]),
      ),
    },
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/restrictions.mts'],
  },
]
