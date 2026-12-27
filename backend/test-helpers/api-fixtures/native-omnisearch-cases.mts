import type { OmnisearchResult } from '../../services/search/index.mts'
import type { ApiFixtureCase } from './types.mts'

/** A signed-in search where the source's own topic is absent from the topic group. */
export const nativeOmnisearchCases: ApiFixtureCase[] = [
  {
    id: 'native.search.combined',
    method: 'GET',
    path: '/api/v1/search',
    query: { q: 'typed' },
    route: { routeTemplate: '/api/v1/search' },
    auth: 'fixture-user',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    pending: true,
    status: 200,
    body: {
      topics: [],
      posts: [],
      posts_page_info: { start_cursor: null, end_cursor: null, has_next_page: false },
      news: [],
      domains: [],
      communities: [],
      people: [{ id: '70000000-0000-7000-8000-000000001101', username: 'typed_ada' }],
      lists: [{ id: '70000000-0000-7000-8000-000000001102', name: 'Typed lists' }],
      sources: [
        {
          id: '70000000-0000-7000-8000-000000001103',
          title: 'Typed News',
          feed_type: 'article',
          rss_feed_url: { url: 'https://news.example.com/feed.xml' },
          home_page_url: null,
          topic: {
            id: '70000000-0000-7000-8000-000000001104',
            name: 'Typed News',
            slug: 'typed-news',
            topic_type: 'rss_feed',
          },
        },
      ],
    } satisfies OmnisearchResult,
    migratedFrom: ['web/lib/api/client/search.mock.test.ts'],
  },
]
