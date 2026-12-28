import createHttpError from 'http-errors'
import { parseBooleanish } from '@ts-shared/utils/query'
import {
  defineQueryContract,
  queryBoolean,
  queryCsvArray,
  queryString,
  queryUuid,
  withQueryContract,
} from '@vouchington/pagination'
import { type PaginationRuntimeLimitBounds, createPaginationParser } from '@modules/pagination'
import {
  extractIdentifier,
  extractIdentifiers,
  extractRssFeedItemId,
  checkShouldReturnEmpty,
  optionalIdentifier,
  resolveFilterIds,
} from './resolve.mts'
import { resolveHashtagTopicSearch } from './hashtag-topic-search.mts'
import { assertNameSearchWordLimit } from './name-word-limit.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { withInternalOmitLimit } from './types.mts'

const topicsParser = createPaginationParser({
  cursor: { type: ['simple', 'score', 'ranking', 'tier'] as const },
  limit: { min: 1, max: 100, default: 25 },
  filters: {
    topicTypes: true,
    sort: ['new', 'best', 'relevance', 'link_count'] as const,
    search: true,
  },
})

const topicsQueryContract = defineQueryContract({
  q: queryString(),
  similar_post: queryString(),
  similar_topic: queryString(),
  similar_rss_feed_item: queryUuid(),
  slugs: queryCsvArray(queryString()),
  spending_category: queryBoolean(),
  rss_feed: queryBoolean(),
})

export function assertLinkCountQueryStandsAlone(query: Record<string, unknown>): void {
  // An unresolved filter would otherwise return an empty page before the link-count guard runs.
  if (
    query.sort === 'link_count' &&
    Object.entries(query).some(
      ([key, value]) => value !== undefined && !['sort', 'limit', 'after'].includes(key),
    )
  ) {
    throw createHttpError(400, 'sort=link_count does not combine with topic search filters')
  }
}

export function prepareTopicsSearchParams(
  query: Record<string, unknown>,
  runtimeLimits?: PaginationRuntimeLimitBounds,
) {
  assertLinkCountQueryStandsAlone(query)
  const validationQuery = prepareQueryForValidation(query, {
    ...topicsParser.queryContract,
    ...topicsQueryContract.queryContract,
  })
  const pagination = topicsParser.parse(query, runtimeLimits)
  if (query.limit !== undefined) validationQuery.limit = pagination.limit
  return {
    validationQuery,
    paginationOptions: pagination,
    similarPostIdentifier: extractIdentifier(query, 'similar_post'),
    similarTopicIdentifier: extractIdentifier(query, 'similar_topic'),
    similarRssFeedItemIdentifier: extractRssFeedItemId(query, 'similar_rss_feed_item'),
    slugs: extractIdentifiers(query, ['slugs'], 100),
    spendingCategory: query.spending_category,
    rssFeed: query.rss_feed,
    q: query.q,
  }
}

export async function resolveTopicsSearchParams(
  prepared: ReturnType<typeof prepareTopicsSearchParams>,
  { anonymous }: { anonymous?: boolean } = {},
) {
  const {
    paginationOptions,
    similarPostIdentifier,
    similarTopicIdentifier,
    similarRssFeedItemIdentifier,
    slugs,
    spendingCategory,
    rssFeed,
    q,
  } = prepared

  const [hashtagSearch, [[similarPostId], [similarTopicId]]] = await Promise.all([
    resolveHashtagTopicSearch(q, { anonymous }),
    resolveFilterIds([
      { entityType: 'post', identifiers: optionalIdentifier(similarPostIdentifier) },
      { entityType: 'topic', identifiers: optionalIdentifier(similarTopicIdentifier) },
    ]),
  ])

  const shouldReturnEmpty =
    checkShouldReturnEmpty(
      [
        { identifier: similarPostIdentifier, resolved: similarPostId },
        { identifier: similarTopicIdentifier, resolved: similarTopicId },
      ],
      [],
    ) ||
    hashtagSearch.hasUnknown ||
    hashtagSearch.filters.some(filter => filter.kind === 'exact_alias')

  const searchOptions = {
    ...paginationOptions,
    ...(hashtagSearch.textSearchQuery && !paginationOptions.text_search_query
      ? { text_search_query: hashtagSearch.textSearchQuery }
      : {}),
    ...(hashtagSearch.topicIds.length > 0 && { hashtag_topic_ids: hashtagSearch.topicIds }),
    ...(similarPostId && { similar_post_id: similarPostId }),
    ...(similarTopicId && { similar_topic_id: similarTopicId }),
    ...(similarRssFeedItemIdentifier && {
      similar_rss_feed_item_id: similarRssFeedItemIdentifier,
    }),
    ...(slugs.length > 0 && { slugs }),
    ...(spendingCategory !== undefined && {
      spending_category: parseBooleanish(spendingCategory),
    }),
    ...(rssFeed !== undefined && { rss_feed: parseBooleanish(rssFeed) }),
  }

  assertNameSearchWordLimit(searchOptions.text_search_query)

  return {
    shouldReturnEmpty,
    searchOptions: withInternalOmitLimit(searchOptions),
  }
}

async function parseTopicsSearchParamsImpl(
  query: Record<string, unknown>,
  runtimeLimits?: PaginationRuntimeLimitBounds,
  options?: { anonymous?: boolean },
) {
  return resolveTopicsSearchParams(prepareTopicsSearchParams(query, runtimeLimits), options)
}

export const parseTopicsSearchParams = withQueryContract(
  parseTopicsSearchParamsImpl,
  topicsParser,
  topicsQueryContract,
)
