import type { ApiFixtureCase } from './types.mts'

const consumers = ['web', 'swift-core', 'dotnet-core'] as const
const routeTemplate = '/api/v1/topics/:idOrSlug/follow-context'
const exactTopic = 'follow-context-exact'
const lowerBoundTopic = 'follow-context-lower-bound'

function topicRoute(slug: string) {
  return {
    path: `/api/v1/topics/${slug}/follow-context`,
    route: { routeTemplate, pathParams: { idOrSlug: slug } },
  }
}
const continuationCursor = 'fixture-topic-follower-cursor'
const emptyGroup = { total: 0, users: [] }

function follower(suffix: string, username: string) {
  return {
    __entity_type: 'user',
    account_type: null,
    id: `00000000-0000-7000-8000-00000000080${suffix}`,
    username,
    roles: [],
    profile_image_id: null,
  }
}

const ada = follower('1', 'ada')
const grace = follower('2', 'grace')
const linus = follower('3', 'linus')

export const nativeTopicFollowContextApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.topics.follow-context.exact-page',
    method: 'GET',
    ...topicRoute(exactTopic),
    auth: 'fixture-user',
    status: 200,
    body: {
      positive_by_following: { total: 1, users: [grace] },
      negative_by_following: emptyGroup,
      following_topic_followers: {
        total: 2,
        total_is_exact: true,
        users: [ada, grace],
        next_cursor: null,
      },
    },
    consumers: [...consumers],
    migratedFrom: [],
  },
  {
    id: 'native.topics.follow-context.lower-bound-page',
    method: 'GET',
    ...topicRoute(lowerBoundTopic),
    auth: 'fixture-user',
    status: 200,
    body: {
      positive_by_following: emptyGroup,
      negative_by_following: emptyGroup,
      following_topic_followers: {
        total: 1,
        total_is_exact: false,
        users: [ada],
        next_cursor: continuationCursor,
      },
    },
    consumers: [...consumers],
    migratedFrom: [],
  },
  {
    id: 'native.topics.follow-context.continuation-page',
    method: 'GET',
    ...topicRoute(lowerBoundTopic),
    query: { after: continuationCursor },
    auth: 'fixture-user',
    status: 200,
    body: {
      positive_by_following: emptyGroup,
      negative_by_following: emptyGroup,
      following_topic_followers: {
        total: 2,
        total_is_exact: true,
        users: [grace, linus],
        next_cursor: null,
      },
    },
    consumers: [...consumers],
    migratedFrom: [],
  },
]
