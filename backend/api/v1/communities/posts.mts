import { experienceFeedWire } from '../../native-experience-response.mts'
import app from '../../app.mts'
import { setPublicCacheHeaders } from '../../cache-headers.mts'
import { getPostHackerNewsSummaries } from '@services/urls/hacker-news-sidecars'
import { apiQuery } from '../../api-query-contract.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import {
  getOptionalAuthAndRateLimit,
  requireAuth,
  validateRequestContract,
} from '../../response-helpers.mts'
import {
  loadCommunityForViewer,
  loadCommunityForPublicationModerator,
  searchPendingPosts,
} from '@services/communities'
import { getPinnedPostIds } from '@services/communities/publications/pinned'
import {
  shouldExcludeCommunityPinnedPosts,
  shouldIncludeCommunityPinnedPosts,
} from '@services/communities/publications/pinned-post-filter'
import { getPostIds } from '@services/posts/search/get-ids'
import { attachExperienceSeriesPreviews } from '@services/posts/experience-series-read'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import { preparePostsSearchParams, resolvePostsSearchParams } from '@services/search-params'
import { resolveHashtagTopicSearch } from '@services/search-params/hashtag-topic-search'
import { VALID_FILTERABLE_POST_TYPES } from '@ts-shared/feed-capabilities'
import { attachPostClaims } from '@services/moderation-claims'
import { getBookmarksForEntityGroups } from '@services/bookmarks/get'
import { attachPostProvenance } from '@services/content-provenance'
import { getPostByAnyCachedBatch, getPostMetricsByAnyCachedBatch } from '@services/entity-fetch'
import { getUrlEmbedsByUrlIds } from '@services/rss-feed-items/get-url-embed'
import { isAdminUser } from '@services/users'
import { indexById } from '@modules/utils'
import type { TimeRange } from '@voucha/types/feed'
import {
  communityPageQuery,
  communityPageQueryInput,
  communityPostsQuery,
} from './query-contracts-helpers.mts'
type CachedPost = Awaited<ReturnType<typeof getPostByAnyCachedBatch>>[number]
async function buildLinkEmbedsSidecar(
  posts: CachedPost[],
  access: 'administrator' | 'public',
): Promise<Record<string, unknown> | undefined> {
  const urlIds = [
    ...new Set(posts.flatMap(p => (p?.post_type === 'link' && p.url_id ? [p.url_id] : []))),
  ]
  if (urlIds.length === 0) return undefined
  const embedsByUrlId = await getUrlEmbedsByUrlIds(urlIds, {}, access)
  const record: Record<string, unknown> = {}
  for (const post of posts) {
    if (post?.post_type === 'link' && post.url_id && embedsByUrlId[post.url_id]) {
      record[post.id] = embedsByUrlId[post.url_id]
    }
  }
  return Object.keys(record).length > 0 ? record : undefined
}
app.route('/api/v1/communities/:idOrSlug/posts').get(async (ctx: Context) => {
  ctx.set('Cache-Control', 'private, no-store')
  apiQuery('GET:/api/v1/communities/:idOrSlug/posts', communityPostsQuery)
  const currentUser = await getOptionalAuthAndRateLimit(
    ctx,
    'GET:/api/v1/communities/:idOrSlug/posts',
  )
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community } = await loadCommunityForViewer(currentUser, idOrSlug)
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/posts', {
    path: ctx.params,
  })
  const limit = ctx.query.limit ? Number(ctx.query.limit) : undefined
  const after = ctx.query.after as string | undefined
  const requestedSort = ctx.query.sort as string | undefined
  const sort = requestedSort === 'hot' ? 'hot' : 'new'
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/posts', {
    query: {
      ...communityPageQueryInput(ctx.query),
      ...(ctx.query.sort !== undefined ? { sort } : {}),
      ...(ctx.query.q !== undefined ? { q: ctx.query.q } : {}),
      ...(ctx.query.time_range !== undefined ? { time_range: ctx.query.time_range } : {}),
    },
  })

  const hashtags = await resolveHashtagTopicSearch(ctx.query.q)
  const pinFilter = {
    hasHashtagFilter: hashtags.hasUnknown || hashtags.filters.length > 0,
    textSearchQuery: hashtags.textSearchQuery,
    topicIds: hashtags.topicIds,
  }
  const excludedPins = shouldExcludeCommunityPinnedPosts(pinFilter)
    ? await getPinnedPostIds(community.id, currentUser ?? null)
    : []
  const prepared = preparePostsSearchParams({
    q: ctx.query.q,
    sort,
    time_range: ctx.query.time_range as TimeRange | undefined,
    limit: limit ?? 20,
    after,
  })
  const { shouldReturnEmpty, searchOptions } = await resolvePostsSearchParams(prepared)
  const result = shouldReturnEmpty
    ? { results: [], page_info: { has_next_page: false, start_cursor: null, end_cursor: null } }
    : await getPostIds(currentUser ?? undefined, {
        ...searchOptions,
        community_id: community.id,
        include_archived_communities: true,
        post_types: [...VALID_FILTERABLE_POST_TYPES],
        exclude_post_ids: excludedPins,
        time_range: searchOptions.time_range ?? '1m',
      })
  const pinnedPostIds = shouldIncludeCommunityPinnedPosts({ after, ...pinFilter })
    ? excludedPins
    : []

  const resultPostIds = result.results.map(p => p.id)
  const allPostIds = [...new Set([...pinnedPostIds, ...resultPostIds])]

  const rawPostsPromise = getPostByAnyCachedBatch(allPostIds).then(posts =>
    attachPostProvenance(posts, currentUser),
  )
  const isNative = isNativeClientTransportRequest(ctx.req)
  if (!isNative && !currentUser && community.visibility === 'public') {
    const containsExperiences = (await rawPostsPromise).some(
      post => post?.post_type === 'experience',
    )
    if (!containsExperiences) setPublicCacheHeaders(ctx)
  }
  const postsWithPreviews = isNative
    ? rawPostsPromise
    : rawPostsPromise.then(posts => attachExperienceSeriesPreviews(currentUser, posts))
  const embedAccess = isAdminUser(currentUser) ? 'administrator' : 'public'

  const output: Record<string, unknown> = {
    pinned_post_ids: pinnedPostIds,
    results: resultPostIds.map(id => ({ __entity_type: 'post' as const, id })),
    page_info: result.page_info,
    posts: postsWithPreviews.then(indexById),
    posts_metrics: getPostMetricsByAnyCachedBatch(allPostIds).then(indexById),
    communities: {
      [community.id]: { id: community.id, name: community.name, slug: community.slug },
    },
    post_link_embeds: rawPostsPromise.then(posts => buildLinkEmbedsSidecar(posts, embedAccess)),
    post_hacker_news_references: getPostHackerNewsSummaries(allPostIds),
  }

  if (currentUser) {
    output.bookmarks = getBookmarksForEntityGroups(currentUser, [
      { entityTypeName: 'post', entities: allPostIds },
    ]).then(b => (Object.keys(b).length > 0 ? b : undefined))
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(experienceFeedWire(ctx, output)))
})

app.route('/api/v1/communities/:idOrSlug/posts/pending').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/communities/:idOrSlug/posts/pending', communityPageQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/communities/:idOrSlug/posts/pending')

  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community } = await loadCommunityForPublicationModerator(currentUser, idOrSlug)
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/posts/pending', {
    path: ctx.params,
  })

  const limit = ctx.query.limit ? Number(ctx.query.limit) : undefined
  const after = ctx.query.after as string | undefined
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/posts/pending', {
    query: communityPageQueryInput(ctx.query),
  })

  const result = await searchPendingPosts(community.id, { limit, after })
  const postIds = result.results.map(p => p.id as string)
  const pendingPostsWithClaims = await attachPostClaims(result.results as Array<{ id: string }>)
  const claimByPostId = new Map(pendingPostsWithClaims.map(r => [r.id, r.claim]))
  const escalatedAtByPostId = new Map(
    result.results.map(r => [
      r.id as string,
      ((r as Record<string, unknown>).escalated_at as string | null) ?? null,
    ]),
  )

  const searchResults = postIds.map(id => ({ __entity_type: 'post' as const, id }))
  const pendingRawPostsPromise = getPostByAnyCachedBatch(postIds).then(posts =>
    attachPostProvenance(posts, currentUser),
  )
  const embedAccess = isAdminUser(currentUser) ? 'administrator' : 'public'

  const output: Record<string, unknown> = {
    results: searchResults,
    page_info: result.page_info,
    posts: pendingRawPostsPromise.then(posts => {
      const byId = indexById(posts)
      for (const [id, post] of Object.entries(byId)) {
        ;(post as Record<string, unknown>).claim = claimByPostId.get(id) ?? null
        ;(post as Record<string, unknown>).escalated_at = escalatedAtByPostId.get(id) ?? null
      }
      return byId
    }),
    posts_metrics: getPostMetricsByAnyCachedBatch(postIds).then(indexById),
    post_link_embeds: pendingRawPostsPromise.then(posts =>
      buildLinkEmbedsSidecar(posts, embedAccess),
    ),
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(experienceFeedWire(ctx, output)))
})
