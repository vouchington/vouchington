import { responseBody } from './static-response-bodies.mts'
import type { ApiFixtureCase } from './types.mts'

const shared: Pick<ApiFixtureCase, 'auth' | 'consumers'> = {
  auth: 'fixture-user',
  consumers: ['web', 'swift-core', 'swift-ui', 'dotnet-core'],
}

const emptySection = {
  results: [],
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  entity_relations: {},
  entity_relation_elections: {},
}

// Relation identifiers are scoped to their table. Keep the same ID in two sections.
function topicSection(slug: string, name: string) {
  const id = '70000000-0000-7000-8000-000000005651'
  const objectId = slug === 'finance' ? 'topic-1' : 'topic-2'
  const votes = { votes_count_down: 1, votes_count_up: 4, votes_score_net: 3 }
  return {
    results: [{ __entity_type: 'entity_relation', id }],
    page_info: { has_next_page: false, start_cursor: `fixture-${slug}`, end_cursor: null },
    entity_relations: {
      [id]: {
        id,
        created_at: '2026-06-01T12:00:00Z',
        created_by_id: 'fixture-user',
        subject_id: 'topic-3',
        object_id: objectId,
        object_data: { id: objectId, name, slug, topic_type: 'topic' },
        votes_score_sort: 3,
        ...votes,
      },
    },
    entity_relation_elections: {
      [id]: { id, __entity_type: 'entity_relation_election', ...votes },
    },
  }
}

export const nativeTopicTagApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.topics.relation-previews',
    method: 'GET',
    path: '/api/v1/topics/topic-3/relation-previews',
    route: {
      routeTemplate: '/api/v1/topics/:idOrSlug/relation-previews',
      pathParams: { idOrSlug: 'topic-3' },
    },
    status: 200,
    auth: 'none',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    body: {
      category: topicSection('finance', 'Finance'),
      related: topicSection('budgeting', 'Budgeting'),
      faq: emptySection,
      landing_page: emptySection,
      terms_of_service: emptySection,
    },
    migratedFrom: ['backend/api/v1/topics/__tests__/topic.relation-previews.test.mts'],
  },
  {
    ...shared,
    id: 'web.topics.publisher-types.default',
    method: 'GET',
    path: '/api/v1/topics/publisher-types',
    route: { routeTemplate: '/api/v1/topics/publisher-types' },
    status: 200,
    body: responseBody('web.topics.publisher-types.default'),
    migratedFrom: ['backend/api/v1/topics/__tests__/publisher-types.test.mts'],
  },
  {
    ...shared,
    id: 'native.topics.user-tags.default',
    method: 'GET',
    path: '/api/v1/topics/user-tags',
    route: { routeTemplate: '/api/v1/topics/user-tags' },
    status: 200,
    body: responseBody('native.topics.user-tags.default'),
    migratedFrom: [
      'backend/api/v1/entity-relations/__tests__/user-tags-authorization.test.mts',
      'https://github.com/vouchington/vouchington-clients/blob/main/swift-clients/core/Tests/VouchaCoreTests/UserTagEndpointTests.swift',
    ],
  },
]
