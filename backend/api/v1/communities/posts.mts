import { getAnonymousCommunityPostsCached } from '@services/posts/anonymous-snapshot'
import { getPostIdsCached } from '@services/entity-fetch/search-caches'
import { clampAnonLimit } from '@services/pagination'
import app from '../../app.mts'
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
import { getPinnedPostIds, getPinnedPostIdsCached } from '@services/communities/publications/pinned'
import {
  shouldExcludeCommunityPinnedPosts,
  shouldIncludeCommunityPinnedPosts,
} from '@services/communities/publications/pinned-post-filter'
import { getPostIds } from '@services/posts/search/get-ids'
import { postListWithExperienceSeries } from '../../experience-series-response.mts'
import { preparePostsSearchParams, resolvePostsSearchParams } from '@services/search-params'
import { resolveHashtagTopicSearch } from '@services/search-params/hashtag-topic-search'
import { VALID_FILTERABLE_POST_TYPES } from '@ts-shared/feed-capabilities'
import { attachPostClaims } from '@services/moderation-claims'
import { getBookmarksForEntityGroups } from '@services/bookmarks/get'
import { labelAndMaskPosts } from '@services/content-provenance'
import { getPostByAnyCachedBatch, getPostMetricsByAnyCachedBatch } from '@services/entity-fetch'
import { buildLinkEmbedsSidecar } from '../../post-link-embeds.mts'
import { isAdminUser } from '@services/users'
import { indexById } from '@modules/utils'
import type { TimeRange } from '@voucha/types/feed'
import type { Post } from '@services/posts'
import {
  communityPageQuery,
  communityPageQueryInput,
  communityPostsQuery,
} from './query-contracts-helpers.mts'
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
  const anonymousPublic = !currentUser && community.visibility === 'public'
  const excludedPins = shouldExcludeCommunityPinnedPosts(pinFilter)
    ? anonymousPublic
      ? await getPinnedPostIdsCached({ communityId: community.id })
      : await getPinnedPostIds(community.id, currentUser)
    : []
  const prepared = preparePostsSearchParams({
    q: ctx.query.q,
    sort,
    time_range: ctx.query.time_range as TimeRange | undefined,
    limit: limit ?? 20,
    after,
  })
  const { shouldReturnEmpty, searchOptions } = await resolvePostsSearchParams(prepared)
  const options = {
    ...searchOptions,
    limit: anonymousPublic ? clampAnonLimit(searchOptions.limit) : searchOptions.limit,
    community_id: community.id,
    include_archived_communities: true,
    post_types: [...VALID_FILTERABLE_POST_TYPES],
    exclude_post_ids: excludedPins,
    time_range: searchOptions.time_range ?? ('1m' as const),
  }
  const result = shouldReturnEmpty
    ? { results: [], page_info: { has_next_page: false, start_cursor: null, end_cursor: null } }
    : anonymousPublic
      ? await getPostIdsCached(options)
      : await getPostIds(currentUser ?? undefined, options)
  const pinnedPostIds = shouldIncludeCommunityPinnedPosts({ after, ...pinFilter })
    ? excludedPins
    : []

  const candidates = [...new Set([...pinnedPostIds, ...result.results.map(post => post.id)])]
  const anonymousPosts = anonymousPublic
    ? await getAnonymousCommunityPostsCached(candidates, community.id)
    : null
  const allPostIds = anonymousPosts?.map(post => post.id) ?? candidates
  const visibleIds = new Set(allPostIds)

  const rawPostsPromise = anonymousPosts
    ? labelAndMaskPosts(anonymousPosts, currentUser)
    : getPostByAnyCachedBatch(allPostIds).then(posts => labelAndMaskPosts(posts, currentUser))
  const { posts: postsWithPreviews } = await postListWithExperienceSeries(
    ctx,
    currentUser,
    rawPostsPromise,
    community.visibility === 'public',
  )
  const embedAccess = isAdminUser(currentUser) ? 'administrator' : 'public'

  const output: Record<string, unknown> = {
    pinned_post_ids: pinnedPostIds.filter(id => visibleIds.has(id)),
    results: result.results.flatMap(({ id }) =>
      visibleIds.has(id) ? [{ __entity_type: 'post' as const, id }] : [],
    ),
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
  await ctx.pipeline(streamJsonObject(output))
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
  const queueFieldsById = new Map(
    result.results.map(r => [r.id as string, r as Record<string, unknown>]),
  )

  const searchResults = postIds.map(id => ({ __entity_type: 'post' as const, id }))
  // Read with the digest the moderator approves by, never from the post cache.
  const pendingRawPostsPromise = labelAndMaskPosts(result.results as Post[], currentUser)
  const embedAccess = isAdminUser(currentUser) ? 'administrator' : 'public'

  const output: Record<string, unknown> = {
    results: searchResults,
    page_info: result.page_info,
    posts: pendingRawPostsPromise.then(posts => {
      const byId = indexById(posts)
      for (const [id, post] of Object.entries(byId)) {
        ;(post as Record<string, unknown>).claim = claimByPostId.get(id) ?? null
        ;(post as Record<string, unknown>).escalated_at =
          queueFieldsById.get(id)?.escalated_at ?? null
        ;(post as Record<string, unknown>).automod_hold =
          queueFieldsById.get(id)?.automod_hold ?? null
      }
      return byId
    }),
    posts_metrics: getPostMetricsByAnyCachedBatch(postIds).then(indexById),
    post_link_embeds: pendingRawPostsPromise.then(posts =>
      buildLinkEmbedsSidecar(posts, embedAccess),
    ),
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})
