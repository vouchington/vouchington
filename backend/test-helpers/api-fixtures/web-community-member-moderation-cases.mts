import { nativeCommunityModerationApiFixtureCases } from './native-community-moderation-cases.mts'
import { community, pageInfo, timestamp, user } from './web-community-data.mts'
import { webCommunityRestrictionApiFixtureCases } from './web-community-restriction-cases.mts'
import type { ApiFixtureCase } from './types.mts'

export const webCommunityMemberModerationApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'web.communities.applications.default',
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/applications`,
    query: { limit: '25' },
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/applications',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      results: [{ __entity_type: 'community_application_summary', id: 'application-1' }],
      page_info: pageInfo,
      community_application_summaries: {
        'application-1': {
          __entity_type: 'community_application_summary',
          id: 'application-1',
          user_id: user.id,
          status: 'pending',
          message_preview: 'I would like to join.',
          answer_count: 0,
          created_at: timestamp,
        },
      },
      users: {
        [user.id]: {
          __entity_type: 'user',
          id: user.id,
          username: user.username,
          roles: [],
          account_type: null,
        },
      },
    },
    consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/applications.mts'],
  },
  {
    id: 'web.communities.application.default',
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/applications/application-1`,
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/applications/:id',
      pathParams: { communitySlug: community.slug, id: 'application-1' },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      community_application: {
        __entity_type: 'community_application',
        id: 'application-1',
        community_id: community.id,
        user_id: user.id,
        answers: {},
        message: 'I would like to join.',
        reviewed_at: null,
        reviewed_by_id: null,
        approved_at: null,
        rejected_at: null,
        rejection_reason: null,
        created_at: timestamp,
      },
    },
    consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/applications.mts'],
  },
  {
    id: 'web.communities.invites.default',
    pending: true,
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/invites`,
    query: { limit: '25' },
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/invites',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      results: [{ __entity_type: 'community_invite', id: 'invite-1' }],
      page_info: pageInfo,
      users: { 'user-2': { id: 'user-2', username: 'river' } },
      community_invites: {
        'invite-1': {
          __entity_type: 'community_invite',
          id: 'invite-1',
          community_id: community.id,
          invited_user_id: 'user-2',
          invited_email: null,
          invited_by_id: user.id,
          accepted_at: null,
          accepted_by_id: null,
          declined_at: null,
          revoked_at: null,
          created_at: timestamp,
        },
      },
    },
    consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/invites.mts'],
  },
  {
    id: 'web.communities.bans.default',
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/bans`,
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/bans',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: { results: [], page_info: pageInfo, community_bans: {}, users: {} },
    consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/bans.mts'],
  },
  ...nativeCommunityModerationApiFixtureCases,
  {
    id: 'web.communities.restrictions.default',
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/restrictions`,
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/restrictions',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      results: [],
      page_info: pageInfo,
      community_restrictions: {},
    },
    consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/restrictions.mts'],
  },
  ...webCommunityRestrictionApiFixtureCases,
]
