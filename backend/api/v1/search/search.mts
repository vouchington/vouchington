import { resolvePastedUrl } from '@services/urls/pasted-search'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import { clampAnonLimit, clampLimit } from '@services/pagination'
import app from '../../app.mts'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { defineQueryContract, queryEnum, queryInteger, queryString } from '@vouchington/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { OMNISEARCH_GROUPS, searchOmnisearch } from '@services/search'
import { resolveHashtagTopicSearch, validateTopicSearchTerms } from '@services/search-params'
import { detectSearchSort, hasTextSearch } from '@modules/search-utils'
import { decodePostSearchCursor } from '@services/posts/search/get-ids-page-info'

const searchQuery = defineQueryContract({
  q: queryString(),
  limit: queryInteger({ minimum: 1, maximum: 100, default: 3 }),
  after: queryString(),
  group: queryEnum(OMNISEARCH_GROUPS),
})

// GET /api/v1/search — combined omnisearch across every search vertical.
// `group` limits the search to one of them.
// Returns a lightweight payload with only the fields the command-search dialog renders.
// Individual vertical failures degrade to [] for that vertical, unless `group` asked for only it.
app.route('/api/v1/search').get(async ctx => {
  apiQuery('GET:/api/v1/search', searchQuery)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/search')

  const rawQ = ctx.query.q as string | undefined
  let limit = clampLimit(ctx.query.limit !== undefined ? Number(ctx.query.limit) : undefined, 3)
  if (!currentUser) {
    limit = clampAnonLimit(limit)
  }
  const query = prepareQueryForValidation(ctx.query, searchQuery.queryContract)
  if (ctx.query.limit !== undefined) query.limit = limit
  validateRequestContract(ctx, 'GET:/api/v1/search', { query })

  validateTopicSearchTerms(ctx.query, [], true)
  const hashtagResult = await resolveHashtagTopicSearch(rawQ, { anonymous: !currentUser })
  const pasted = await resolvePastedUrl(rawQ, { text_search_query: hashtagResult.textSearchQuery })
  const textSearchQuery = pasted ? undefined : hashtagResult.textSearchQuery
  const hashtagTopicIds = hashtagResult.topicIds
  const hashtagAliasIds = hashtagResult.filters.flatMap(filter =>
    filter.kind === 'exact_alias' ? [filter.aliasId] : [],
  )
  const hasUnknownHashtag = hashtagResult.hasUnknown
  const postAfter = ctx.query.after as string | undefined
  if (postAfter) {
    const cursorOptions = { after: postAfter, text_search_query: textSearchQuery }
    decodePostSearchCursor(
      cursorOptions,
      detectSearchSort(cursorOptions),
      hasTextSearch(cursorOptions),
    )
  }

  if (
    pasted === null ||
    (pasted && ctx.query.group) ||
    hasUnknownHashtag ||
    // PostgreSQL text cannot hold a null character, so nothing matches one.
    rawQ?.includes('\0') ||
    (!pasted &&
      !textSearchQuery?.trim() &&
      hashtagTopicIds.length === 0 &&
      hashtagAliasIds.length === 0)
  ) {
    ctx.json({
      topics: [],
      posts: [],
      posts_page_info: { start_cursor: null, end_cursor: null, has_next_page: false },
      news: [],
      domains: [],
      communities: [],
      people: [],
      sources: [],
      lists: [],
    })
    return
  }

  const result = await searchOmnisearch({
    currentUser,
    pastedUrlId: pasted?.pasted_url_id,
    textSearchQuery,
    hashtagTopicIds,
    hashtagAliasIds,
    hasUnknownHashtag,
    limit,
    postAfter,
    group: ctx.query.group as (typeof OMNISEARCH_GROUPS)[number] | undefined,
  })

  setAnonymousPublicCacheHeaders(ctx, currentUser)

  ctx.json(result)
})
