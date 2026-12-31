import { topic } from './data.mts'
import { topicElection } from './election-data.mts'
import { detailTopic, topicMetrics } from './topic-metrics-data.mts'
import type { ApiFixtureCase } from './types.mts'

export const publicTopicWithLogoPlacement = {
  ...topic,
  logo_image_id: '00000000-0000-7000-8000-000000000205',
  logo_image_placement: {
    placement_id: '00000000-0000-7000-8000-000000000306',
    placement_revision: 3,
    image_id: '00000000-0000-7000-8000-000000000205',
  },
  hero_image_id: '00000000-0000-7000-8000-000000000206',
  hero_image_placement: {
    placement_id: '00000000-0000-7000-8000-000000000307',
    placement_revision: 4,
    image_id: '00000000-0000-7000-8000-000000000206',
  },
}

export const topicDetail = {
  topic: detailTopic(publicTopicWithLogoPlacement),
  experiences_indexable: false,
  html: '',
  counts_are_minimum: true,
  topic_metrics: topicMetrics,
  topic_election: topicElection,
  topic_categories: [],
  topic_parents: [],
  topic_children: [],
  topic_parents_total_count: 0,
  topic_children_total_count: 0,
  topic_parents_page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  topic_children_page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  topic_content_update: null,
  election_vote: null,
}

const hierarchyCase = {
  method: 'GET',
  path: '/api/v1/topics/test-topic',
  route: { routeTemplate: '/api/v1/topics/:idOrSlug', pathParams: { idOrSlug: 'test-topic' } },
  auth: 'fixture-user',
  status: 200,
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  pending: true,
  migratedFrom: ['backend/api/v1/topics/__tests__/topic-page-cache.test.mts'],
} satisfies Partial<ApiFixtureCase>

const firstHierarchy = {
  ...topicDetail,
  topic_parents: [{ ...detailTopic(topic), id: 'topic-2', slug: 'finance', name: 'Finance' }],
  topic_children: [{ ...detailTopic(topic), id: 'topic-3', slug: 'travel', name: 'Travel' }],
  topic_parents_total_count: 2,
  topic_children_total_count: 2,
  topic_parents_page_info: { has_next_page: true, start_cursor: 'p1', end_cursor: 'parent+/=' },
  topic_children_page_info: { has_next_page: true, start_cursor: 'c1', end_cursor: 'child+/=' },
}

export const topicHierarchyCases: ApiFixtureCase[] = [
  {
    ...hierarchyCase,
    id: 'native.topics.hierarchy',
    body: firstHierarchy,
  },
  {
    ...hierarchyCase,
    id: 'native.topics.hierarchy.parents',
    query: { parents_after: 'parent+/=' },
    body: {
      ...firstHierarchy,
      topic_parents: [{ ...detailTopic(topic), id: 'topic-4', slug: 'money', name: 'Money' }],
      topic_parents_page_info: { has_next_page: false, start_cursor: 'p2', end_cursor: null },
    },
  },
  {
    ...hierarchyCase,
    id: 'native.topics.hierarchy.children',
    query: { children_after: 'child+/=' },
    body: {
      ...firstHierarchy,
      topic_children: [{ ...detailTopic(topic), id: 'topic-5', slug: 'miles', name: 'Miles' }],
      topic_children_page_info: { has_next_page: false, start_cursor: 'c2', end_cursor: null },
    },
  },
]
