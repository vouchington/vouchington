import { queryEmbedding, fillMatches } from './omnisearch-semantic.mts'
import { getCachedSearchEmbedding } from '@services/embeddings/search/get-cached'
import onError from '@modules/on-error'
import { clampLimit, getPaginationLimits } from '@services/pagination'
import { getTopicIds } from '@services/topics/search/get-ids'
import { getTopicIdsCached } from '@services/entity-fetch/search-caches'
import { getTopicByAnyCachedBatch } from '@services/topics/get-cached'
import { assertNameSearchWordLimit, isNameSearchTooLong } from '@services/search-params'
import {
  searchCommunitiesVertical,
  searchDomainsVertical,
} from './omnisearch-domains-communities.mts'
import {
  searchListsVertical,
  searchPeopleVertical,
  searchSourcesVertical,
} from './omnisearch-people-sources.mts'
import { searchNewsVertical, searchPostsVertical } from './omnisearch-content-verticals.mts'
import type {
  OmnisearchCommunity,
  OmnisearchDomain,
  OmnisearchPost,
  OmnisearchList,
  OmnisearchNewsItem,
  OmnisearchOptions,
  OmnisearchPerson,
  OmnisearchSource,
} from './omnisearch-types.mts'
export { OMNISEARCH_GROUPS } from './omnisearch-types.mts'
export type { OmnisearchPost, OmnisearchNewsItem, OmnisearchOptions } from './omnisearch-types.mts'

export type OmnisearchTopic = {
  id: string
  name: string
  slug: string
  topic_type: string
}

export type OmnisearchResult = {
  topics: OmnisearchTopic[]
  posts: OmnisearchPost[]
  posts_page_info: Awaited<ReturnType<typeof searchPostsVertical>>['page_info']
  news: OmnisearchNewsItem[]
  domains: OmnisearchDomain[]
  communities: OmnisearchCommunity[]
  people: OmnisearchPerson[]
  sources: OmnisearchSource[]
  lists: OmnisearchList[]
}

async function searchTopicsVertical(options: OmnisearchOptions): Promise<OmnisearchTopic[]> {
  const {
    currentUser,
    textSearchQuery,
    hashtagTopicIds,
    hashtagAliasIds,
    hasUnknownHashtag,
    limit = getPaginationLimits(3).default,
  } = options
  if (hasUnknownHashtag || hashtagAliasIds?.length) return []
  const params = {
    text_search_query: textSearchQuery,
    hashtag_topic_ids: hashtagTopicIds?.length ? hashtagTopicIds : undefined,
    limit,
  }
  if (currentUser) return (await getTopicIds(params)).results.map(toOmnisearchTopic)
  const ids = (await getTopicIdsCached(params)).results.map(r => r.id)
  const topics = await getTopicByAnyCachedBatch(ids)
  // A merged topic resolves to another id, which this search did not match.
  return topics.flatMap((topic, index) =>
    topic?.id === ids[index] ? [toOmnisearchTopic(topic)] : [],
  )
}

function toOmnisearchTopic({ id, name, slug, topic_type }: OmnisearchTopic): OmnisearchTopic {
  return { id, name, slug, topic_type }
}

const EMPTY_POSTS: Awaited<ReturnType<typeof searchPostsVertical>> = {
  results: [],
  page_info: { start_cursor: null, end_cursor: null, has_next_page: false },
}

function shouldRunNameVertical(
  group: OmnisearchOptions['group'],
  target: 'topics' | 'communities' | 'sources' | 'lists',
  skipNameSearch: boolean,
): boolean {
  if (skipNameSearch) return false
  if (!group) return true
  return (target === 'sources' || target === 'lists') && group === target
}

/**
 * Fan out across the search verticals in parallel and return a lightweight
 * merged payload.  Individual vertical failures degrade to an empty array for
 * that vertical rather than failing the whole request. A `group` request has no
 * other vertical to protect, so its failure is thrown: an empty result would read as no match.
 */
export async function searchOmnisearch(
  input: OmnisearchOptions,
  lookupEmbedding = getCachedSearchEmbedding,
): Promise<OmnisearchResult> {
  const options = { ...input, limit: clampLimit(input.limit, 3) }
  const { group } = options
  if (group === 'sources' || group === 'lists') {
    assertNameSearchWordLimit(options.textSearchQuery)
  }
  const skipNameSearch = !group && isNameSearchTooLong(options.textSearchQuery)
  const skipContent = group || options.pastedUrlId === null
  const embedding = queryEmbedding(options, lookupEmbedding)
  const results = await Promise.allSettled([
    // Sources replace their topics below, so read extra. The topic search caps the read, so a large
    // `limit` can still come up short.
    shouldRunNameVertical(group, 'topics', skipNameSearch)
      ? searchTopicsVertical({ ...options, limit: options.limit * 2 })
      : [],
    skipContent
      ? EMPTY_POSTS
      : searchPostsVertical(options).then(async page => {
          if (options.postAfter || page.page_info.has_next_page) return page
          const matches = await fillMatches(
            page.results,
            options.limit,
            embedding,
            async vector => (await searchPostsVertical(options, vector)).results,
          )
          return { ...page, results: matches }
        }),
    skipContent
      ? []
      : searchNewsVertical(options).then(words =>
          fillMatches(words, options.limit, embedding, vector =>
            searchNewsVertical(options, vector),
          ),
        ),
    group ? [] : searchDomainsVertical(options),
    shouldRunNameVertical(group, 'communities', skipNameSearch)
      ? searchCommunitiesVertical(options)
      : [],
    group && group !== 'people' ? [] : searchPeopleVertical(options),
    shouldRunNameVertical(group, 'sources', skipNameSearch) ? searchSourcesVertical(options) : [],
    shouldRunNameVertical(group, 'lists', skipNameSearch) ? searchListsVertical(options) : [],
  ])
  for (const result of results) {
    if (result.status === 'fulfilled') continue
    if (group) throw result.reason
    onError(result.reason as Error)
  }
  const [topicsR, postsR, newsR, domainsR, communitiesR, peopleR, sourcesR, listsR] = results
  const posts = postsR.status === 'fulfilled' ? postsR.value : EMPTY_POSTS
  const sources = sourcesR.status === 'fulfilled' ? sourcesR.value : []
  const sourceTopicIds = new Set(sources.map(source => source.topic.id))
  const topics = topicsR.status === 'fulfilled' ? topicsR.value : []

  return {
    // A source and its topic share a page, so the source stands for both.
    topics: topics.filter(topic => !sourceTopicIds.has(topic.id)).slice(0, options.limit),
    posts: posts.results,
    posts_page_info: posts.page_info,
    news:
      newsR.status === 'fulfilled' ? newsR.value.map(({ storyId: _storyId, ...item }) => item) : [],
    domains: domainsR.status === 'fulfilled' ? domainsR.value : [],
    communities: communitiesR.status === 'fulfilled' ? communitiesR.value : [],
    people: peopleR.status === 'fulfilled' ? peopleR.value : [],
    sources,
    lists: listsR.status === 'fulfilled' ? listsR.value : [],
  }
}
