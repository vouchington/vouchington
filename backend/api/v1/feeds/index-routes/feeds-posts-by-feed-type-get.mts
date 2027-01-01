import { validateTopicSearchTerms } from '@services/search-params'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { indexById } from '@modules/utils'
import { getUserPublicByAnyCachedBatch } from '@services/entity-fetch'
import { postFeedResponse } from '../../../post-feed-response.mts'
import { feedBookmarks } from '../../../feed-bookmarks-response.mts'
import { getPostFeedIds } from '@services/feeds'
import { VALID_POST_FEED_TYPES, type PostFeedType } from '@services/feeds/types'
import { parseNumberParams } from '@ts-shared/utils/query'
import app from '../../../app.mts'
import { requireAuth } from '../../../response-helpers.mts'
import { apiQuery } from '../../../api-query-contract.mts'
import { parseAndValidatePaginatedRequest } from '../../../validate-paginated-query.mts'

import {
  loadOptionalFeedCommunityScope,
  parseHashtagFeedSearchOptions,
  postFeedExtraQuery,
  postFeedParser,
} from './shared.mts'

app.route('/api/v1/feeds/posts/:feed_type').get(async (ctx: Context) => {
  ctx.set('Cache-Control', 'private, no-store')
  apiQuery('GET:/api/v1/feeds/posts/:feed_type', postFeedParser, postFeedExtraQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/feeds/posts/:feed_type')

  const feedType = ctx.params.feed_type as PostFeedType
  ctx.assert(
    VALID_POST_FEED_TYPES.includes(feedType),
    404,
    `Invalid feed_type. Must be one of: ${VALID_POST_FEED_TYPES.join(', ')}`,
  )

  // Parse pagination and common filters (sort is parsed as 'new' | 'hot' | undefined)
  validateTopicSearchTerms(ctx.query, [], true)
  const paginationOptions = parseAndValidatePaginatedRequest(
    ctx,
    'GET:/api/v1/feeds/posts/:feed_type',
    postFeedParser,
    { path: true, extraQueryContracts: [postFeedExtraQuery.queryContract] },
  )
  const hashtagSearchOptions = await parseHashtagFeedSearchOptions(ctx.query)

  const communityParam = ctx.query.community as string | undefined
  const communityScope = await loadOptionalFeedCommunityScope(currentUser, feedType, communityParam)
  const options = {
    ...paginationOptions,
    ...parseNumberParams(ctx.query, ['min_score_follow_users', 'min_score_follow_topics']),
    ...hashtagSearchOptions,
    feed_type: feedType,
    community_id: communityScope?.community.id,
  }

  const result = await getPostFeedIds(currentUser, options)
  const postIds = result.results.map(r => r.entity_id)
  const sharedByUserIds = [
    ...new Set(result.results.flatMap(r => (r.shared_by_id ? [r.shared_by_id] : []))),
  ]

  const posts = postFeedResponse(currentUser, postIds)
  const output = {
    results: result.results,
    page_info: result.page_info,
    ...posts,
    ...feedBookmarks(currentUser, { posts: posts.posts }),
    users: getUserPublicByAnyCachedBatch(sharedByUserIds).then(indexById),
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})
