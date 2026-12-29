import { getTopicSearchTermLimit, searchParamsMaxValues } from './config.mts'
import { postExperienceFilters } from './post-experience-filters.mts'
import { postRecommendationFilters, isRecommendationOnly } from './post-recommendation-filters.mts'
import { isUUID } from '@modules/utils'
import { parseBooleanish } from '@ts-shared/utils/query'
import { withQueryContract } from '@vouchington/pagination'
import { validatePostTypes, type PaginationRuntimeLimitBounds } from '@modules/pagination'
import { VALID_SEARCH_POST_TYPES } from '@ts-shared/feed-capabilities'
import {
  extractIdentifier,
  extractIdentifiers,
  extractRssFeedItemId,
  checkShouldReturnEmpty,
  optionalIdentifier,
  resolveFilterIds,
} from './resolve.mts'
import { resolveHashtagTopicSearch, validateTopicSearchTerms } from './hashtag-topic-search.mts'
import { postsParser, postsQueryContract } from './parse-posts-contract.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { withInternalOmitLimit } from './types.mts'
export function preparePostsSearchParams(
  query: Record<string, unknown>,
  runtimeLimits?: PaginationRuntimeLimitBounds,
) {
  const postTypes = validatePostTypes(query.post_types, VALID_SEARCH_POST_TYPES)
  const literalQuery = isRecommendationOnly(postTypes)
  const topicLimit = getTopicSearchTermLimit()
  validateTopicSearchTerms(query, ['topic', 'topics'], !literalQuery, topicLimit)
  validateTopicSearchTerms(query, ['category', 'categories'], false, topicLimit)
  const validationQuery = prepareQueryForValidation(query, {
    ...postsParser.queryContract,
    ...postsQueryContract.queryContract,
  })
  const pagination = postsParser.parse(query, runtimeLimits)
  if (query.limit !== undefined) validationQuery.limit = pagination.limit
  return {
    validationQuery,
    paginationOptions: pagination,
    postTypes,
    creatorIdentifier: extractIdentifier(query, 'creator'),
    communityIdRaw: typeof query.community_id === 'string' ? query.community_id : undefined,
    trendingMinScore: query.trending_min_score,
    urlIdentifier: extractIdentifier(query, 'url'),
    similarPostIdentifier: extractIdentifier(query, 'similar_post'),
    similarTopicIdentifier: extractIdentifier(query, 'similar_topic'),
    reviewTopicIdentifier: extractIdentifier(query, 'review_topic'),
    experienceTopicIdentifier: extractIdentifier(query, 'experience_topic'),
    similarRssFeedItemIdentifier: extractRssFeedItemId(query, 'similar_rss_feed_item'),
    uniqueTopicIdentifiers: extractIdentifiers(query, ['topic', 'topics'], topicLimit),
    uniqueCategoryIdentifiers: extractIdentifiers(query, ['category', 'categories'], topicLimit),
    storyIdRaw: typeof query.story_id === 'string' ? query.story_id : undefined,
    drafts: query.drafts,
    hasHackerNewsReferences: query.has_hacker_news_references,
    experienceTemplateKey: query.experience_template_key,
    topicRecommendationStatus: query.topic_recommendation_status,
    experienceResult: query.experience_result,
    experienceCreditScoreRange: query.experience_credit_score_range,
    q: query.q,
  }
}
/** The topic, category and hashtag filters of a post search, without duplicates. */
function topicFilterOptions(
  topicIds: (string | null)[],
  categoryIds: (string | null)[],
  hashtagSearch: Awaited<ReturnType<typeof resolveHashtagTopicSearch>>,
) {
  const universalTopicIds = [
    ...new Set([...topicIds.filter((id): id is string => id !== null), ...hashtagSearch.topicIds]),
  ]
  const relatedIds = [...new Set(categoryIds.filter((id): id is string => id !== null))]
  const aliasIds = hashtagSearch.filters.flatMap(filter =>
    filter.kind === 'exact_alias' ? [filter.aliasId] : [],
  )
  return {
    ...(universalTopicIds.length > 0 && { universal_topic_ids: universalTopicIds }),
    ...(relatedIds.length > 0 && { related_topic_ids: relatedIds }),
    ...(aliasIds.length > 0 && { hashtag_alias_ids: aliasIds }),
  }
}
export async function resolvePostsSearchParams(
  prepared: ReturnType<typeof preparePostsSearchParams>,
  { anonymous }: { anonymous?: boolean } = {},
) {
  const {
    paginationOptions,
    postTypes,
    creatorIdentifier,
    communityIdRaw,
    trendingMinScore,
    urlIdentifier,
    similarPostIdentifier,
    similarTopicIdentifier,
    reviewTopicIdentifier,
    experienceTopicIdentifier,
    similarRssFeedItemIdentifier,
    uniqueTopicIdentifiers,
    uniqueCategoryIdentifiers,
    storyIdRaw,
    drafts,
    hasHackerNewsReferences,
    experienceTemplateKey,
    topicRecommendationStatus,
    experienceResult,
    experienceCreditScoreRange,
    q,
  } = prepared
  const hashtagSearch = await resolveHashtagTopicSearch(
    isRecommendationOnly(postTypes) ? undefined : q,
    { maxMentions: searchParamsMaxValues.max_topic_search_terms, limitStatus: 400, anonymous },
  )
  const [
    [creatorId],
    [urlId],
    [similarPostId],
    [similarTopicId],
    [reviewTopicId],
    [experienceTopicId],
    resolvedTopicIds,
    resolvedCategoryIds,
  ] = await resolveFilterIds([
    { entityType: 'user', identifiers: optionalIdentifier(creatorIdentifier) },
    { entityType: 'url', identifiers: optionalIdentifier(urlIdentifier) },
    { entityType: 'post', identifiers: optionalIdentifier(similarPostIdentifier) },
    { entityType: 'topic', identifiers: optionalIdentifier(similarTopicIdentifier) },
    { entityType: 'topic', identifiers: optionalIdentifier(reviewTopicIdentifier) },
    { entityType: 'topic', identifiers: optionalIdentifier(experienceTopicIdentifier) },
    { entityType: 'topic', identifiers: uniqueTopicIdentifiers },
    { entityType: 'topic', identifiers: uniqueCategoryIdentifiers },
  ])
  const storyId = storyIdRaw !== undefined && isUUID(storyIdRaw) ? storyIdRaw : undefined
  const shouldReturnEmpty =
    checkShouldReturnEmpty(
      [
        { identifier: creatorIdentifier, resolved: creatorId },
        { identifier: urlIdentifier, resolved: urlId },
        { identifier: similarPostIdentifier, resolved: similarPostId },
        { identifier: similarTopicIdentifier, resolved: similarTopicId },
        { identifier: reviewTopicIdentifier, resolved: reviewTopicId },
        { identifier: experienceTopicIdentifier, resolved: experienceTopicId },
      ],
      [
        { identifiers: uniqueTopicIdentifiers, resolved: resolvedTopicIds },
        { identifiers: uniqueCategoryIdentifiers, resolved: resolvedCategoryIds },
      ],
    ) ||
    (storyIdRaw !== undefined && storyId === undefined) ||
    (communityIdRaw !== undefined && !isUUID(communityIdRaw)) ||
    hashtagSearch.hasUnknown
  const searchOptions = {
    ...paginationOptions,
    ...(postTypes && { post_types: postTypes }),
    ...(q && !paginationOptions.text_search_query && hashtagSearch.textSearchQuery
      ? { text_search_query: hashtagSearch.textSearchQuery }
      : {}),
    ...postRecommendationFilters(postTypes, q, topicRecommendationStatus),
    ...(urlId && { url_id: urlId }),
    ...(creatorId && { user_id: creatorId }),
    ...(communityIdRaw && isUUID(communityIdRaw) && { community_id: communityIdRaw }),
    ...(trendingMinScore !== undefined && { trending_min_score: Number(trendingMinScore) }),
    ...(similarPostId && { similar_post_id: similarPostId }),
    ...(similarTopicId && { similar_topic_id: similarTopicId }),
    ...(reviewTopicId && { review_topic_ids: [reviewTopicId] }),
    ...(experienceTopicId && { experience_topic_ids: [experienceTopicId] }),
    ...(similarRssFeedItemIdentifier && {
      similar_rss_feed_item_id: similarRssFeedItemIdentifier,
    }),
    ...topicFilterOptions(resolvedTopicIds, resolvedCategoryIds, hashtagSearch),
    ...(drafts !== undefined && { drafts: parseBooleanish(drafts) }),
    ...(hasHackerNewsReferences !== undefined && {
      has_hacker_news_references: parseBooleanish(hasHackerNewsReferences),
    }),
    ...(typeof experienceTemplateKey === 'string' && experienceTemplateKey.trim()
      ? { experience_template_key: experienceTemplateKey.trim() }
      : {}),
    ...postExperienceFilters(experienceResult, experienceCreditScoreRange),
    ...(storyId && { story_id: storyId }),
  }
  return {
    shouldReturnEmpty,
    searchOptions: withInternalOmitLimit(searchOptions),
  }
}
export const parsePostsSearchParams = withQueryContract(
  async (
    query: Record<string, unknown>,
    runtimeLimits?: PaginationRuntimeLimitBounds,
    options?: { anonymous?: boolean },
  ) => resolvePostsSearchParams(preparePostsSearchParams(query, runtimeLimits), options),
  postsParser,
  postsQueryContract,
)
