import { encodeScopedAliasCursor } from '@modules/pagination'
import type { ApiFixtureCase } from './types.mts'

const topicId = '70000000-0000-7000-8000-000000005170'
const aliasId = '70000000-0000-7000-8000-000000005173'
const aliasCursor = encodeScopedAliasCursor('travel', `topic-aliases:${topicId}:alias-asc`)

export const nativeTopicAliasCases: ApiFixtureCase[] = [
  {
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    pending: true,
    id: 'native.topics.aliases.page',
    auth: 'fixture-admin',
    method: 'GET',
    path: `/api/v1/topics/${topicId}/aliases`,
    route: {
      routeTemplate: '/api/v1/topics/:idOrSlug/aliases',
      pathParams: { idOrSlug: topicId },
    },
    query: { limit: '1' },
    status: 200,
    body: {
      results: [{ id: aliasId, alias: 'travel', topic_id: topicId }],
      page_info: { has_next_page: true, start_cursor: aliasCursor, end_cursor: aliasCursor },
    },
    migratedFrom: ['backend/api/v1/topics/__tests__/topic-aliases-pagination.test.mts'],
  },
  {
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    pending: true,
    id: 'native.topics.aliases.unlink',
    auth: 'fixture-admin',
    method: 'DELETE',
    path: `/api/v1/topics/${topicId}/aliases/${aliasId}`,
    route: {
      routeTemplate: '/api/v1/topics/:idOrSlug/aliases/:aliasId',
      pathParams: { idOrSlug: topicId, aliasId },
    },
    status: 202,
    body: { topic_alias_id: aliasId, topic_id: topicId, status: 'unlinking' },
    migratedFrom: ['backend/api/v1/topics/aliases.generated.test.mts'],
  },
]
