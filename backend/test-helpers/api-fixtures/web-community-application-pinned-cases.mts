import { community, communityPost, user } from './web-community-data.mts'
import type { ApiFixtureCase } from './types.mts'

const originalRevision = '00000000-0000-7000-8000-000000001220'
const savedRevision = '00000000-0000-7000-8000-000000001221'
const edit = {
  question: 'Which days work for you?',
  field_type: 'multi_select',
  options: ['Saturday', 'Sunday'],
  is_required: false,
}
const save = {
  method: 'PUT',
  path: `/api/v1/communities/${community.slug}/application-questions`,
  route: {
    routeTemplate: '/api/v1/communities/:idOrSlug/application-questions',
    pathParams: { idOrSlug: community.slug },
  },
  auth: 'fixture-user',
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  pending: true,
  migratedFrom: ['backend/api/v1/communities/application-questions.mts'],
} satisfies Omit<ApiFixtureCase, 'id' | 'status' | 'body'>

export const webCommunityApplicationPinnedApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'web.communities.application-questions.default',
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/application-questions`,
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/application-questions',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      revision: originalRevision,
      questions: [
        {
          id: 'question-1',
          community_id: community.id,
          question: 'Why do you want to join?',
          field_type: 'long_text',
          is_required: true,
          options: null,
          order_index: 0,
          created_at: community.created_at,
          deleted_at: null,
        },
      ],
    },
    consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/application-questions.mts'],
  },
  {
    ...save,
    id: 'native.communities.application-questions.replace',
    requestBody: { expected_revision: originalRevision, questions: [edit] },
    status: 200,
    body: {
      revision: savedRevision,
      questions: [
        {
          ...edit,
          id: 'question-2',
          community_id: community.id,
          order_index: 0,
          created_at: community.created_at,
          deleted_at: null,
        },
      ],
    },
  },
  {
    ...save,
    id: 'native.communities.application-questions.clear',
    requestBody: { expected_revision: savedRevision, questions: [] },
    status: 200,
    body: { revision: '00000000-0000-7000-8000-000000001222', questions: [] },
  },
  {
    ...save,
    id: 'native.communities.application-questions.changed',
    requestBody: { expected_revision: originalRevision, questions: [] },
    status: 409,
    backendResponseContractKey: 'PUT:/api/v1/communities/:idOrSlug/application-questions#changed',
    body: {
      message: 'Community application questions changed',
      code: 'COMMUNITY_APPLICATION_QUESTIONS_CHANGED',
    },
  },
  {
    id: 'web.communities.pinned-posts.default',
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/pinned-posts`,
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/pinned-posts',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      pinned_posts: [
        {
          __entity_type: 'community_pinned_post',
          community_id: community.id,
          post_id: communityPost.id,
          order_index: 0,
          pinned_by_id: user.id,
          created_at: community.created_at,
        },
      ],
    },
    consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/communities/pinned-posts.mts'],
  },
]
