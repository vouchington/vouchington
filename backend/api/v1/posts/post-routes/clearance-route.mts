import { getCommentFoldReasons } from '@services/entity-relations'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { indexById } from '@modules/utils'
import {
  getAnonymousCommentDescendantsPageCached,
  getCommentDescendantsPage,
} from '@services/comments'
import { maybeSanitizeElections } from '@services/elections-votes/shared/sanitize-election'
import { getPostMetricsByAnyCachedBatch } from '@services/entity-fetch'
import { getAdminUserIdsFromPosts } from '@services/markdown/admin-users'
import { renderMarkdownBatch } from '@services/markdown/batch-render'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import { getCommunityMember } from '@services/communities/members/get'
import { labelAndMaskPosts } from '@services/content-provenance'
import {
  getPostsOrDeletedCommentStubs,
  getRequestedPostReadState,
  maskPlaceholderMetrics,
} from '@services/posts'
import type { CommunityMemberRole } from '@services/communities/types'
import { isAdminUser } from '@services/users'
import app from '../../../app.mts'
import { withCommentPermissions } from '../comment-permissions.mts'
import { setPublicCacheHeaders } from '../../../cache-headers.mts'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../../response-helpers.mts'
import { apiQuery } from '../../../api-query-contract.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import {
  getPostElectionSidecars,
  indexPostModerationsByPostId,
  getPostElectionVotesWithModerations,
} from '../admin-moderation-data.mts'
import { getRouteAccessPost, getRoutePostByAnyCached } from '@services/posts/route-access'
import {
  getAnonymousPostSnapshotByAnyCached,
  getAnonymousPostRowsByIdsCached,
} from '@services/posts/anonymous-snapshot'
import {
  commentDescendantPaginationParser as descendantsParser,
  parseCommentDescendantPagination,
} from '@services/search-params/comment-descendant-pagination'

app.route('/api/v1/posts/:idOrSlug/descendants').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/posts/:idOrSlug/descendants', descendantsParser)
  const currentUser = await getOptionalAuthAndRateLimit(
    ctx,
    'GET:/api/v1/posts/:idOrSlug/descendants',
  )
  const { post, root, readState } = currentUser
    ? await (async () => {
        const { post: loadedPost, root: loadedRoot } = await getRoutePostByAnyCached(
          ctx.params.idOrSlug!,
          {
            includeDeleted: true,
          },
        )
        if (!loadedPost) return { post: null, root: null, readState: null }
        return {
          post: loadedPost,
          root: loadedRoot,
          readState: await getRequestedPostReadState(
            currentUser,
            loadedPost,
            loadedPost.root_post_id ? loadedRoot : null,
          ),
        }
      })()
    : await getAnonymousPostSnapshotByAnyCached(ctx.params.idOrSlug!)
  ctx.assert(post, 404, 'Post not found')

  // A placeholder comment can start a walk, so a collapsed one can be expanded.
  const rootPost = await getRouteAccessPost(post, root)
  ctx.assert(rootPost, 404, 'Post not found')
  ctx.assert(readState, 404, 'Post not found')

  const pagination = parseCommentDescendantPagination(ctx.query)
  const { after: _rawAfter, ...queryWithoutAfter } = ctx.query
  const validationQuery = prepareQueryForValidation(
    pagination.after === undefined
      ? queryWithoutAfter
      : { ...queryWithoutAfter, after: pagination.after },
    descendantsParser.queryContract,
  )
  if (ctx.query.limit !== undefined) validationQuery.limit = pagination.limit
  validateRequestContract(ctx, 'GET:/api/v1/posts/:idOrSlug/descendants', {
    path: ctx.params,
    query: validationQuery,
  })
  const pageOptions = { limit: pagination.limit, after: pagination.after }
  const { ids: commentIds, pageInfo } = currentUser
    ? await getCommentDescendantsPage(currentUser, post, pageOptions)
    : await getAnonymousCommentDescendantsPageCached(post, pageOptions)
  const results = commentIds.map(id => ({
    id,
    __entity_type: 'post' as const,
    ranking: 0,
    search_vector_ts: null,
  }))

  ctx.set('Cache-Control', 'private, no-store')
  if (!currentUser) setPublicCacheHeaders(ctx)

  let communityMemberRole: CommunityMemberRole | null = null
  if (currentUser && rootPost.community_id) {
    const membership = await getCommunityMember(rootPost.community_id, currentUser.id)
    communityMemberRole = membership?.role ?? null
  }

  const postsPromise = (
    currentUser
      ? getPostsOrDeletedCommentStubs(commentIds)
      : getAnonymousPostRowsByIdsCached(commentIds, 'direct-body').then(rows =>
          rows.map(row => row.post),
        )
  ).then(posts => labelAndMaskPosts(posts, currentUser))
  const { moderations: moderationsPromise, elections: electionsPromise } = getPostElectionSidecars(
    currentUser,
    commentIds,
  )
  const output: Record<string, unknown> = {
    results,
    page_info: pageInfo,
    posts: postsPromise.then(async posts => {
      const byId = indexById(posts)
      if (!currentUser) return byId
      const authorByComment = new Map<string, string>()
      if (communityMemberRole !== 'moderator' && communityMemberRole !== 'owner') {
        for (const comment of Object.values(byId)) {
          if (!comment.is_anonymous && !comment.placeholder_state && comment.created_by_id) {
            authorByComment.set(comment.id, comment.created_by_id)
          }
        }
      }
      const reasons = await getCommentFoldReasons(currentUser.id, [
        ...new Set(authorByComment.values()),
      ])
      const contentEditNow = Date.now()
      return Object.fromEntries(
        Object.entries(byId).map(([id, p]) => {
          const comment = withCommentPermissions(
            currentUser,
            p,
            communityMemberRole,
            contentEditNow,
          )
          const author = authorByComment.get(id)
          const reason = author && reasons.get(author)
          return [id, reason ? { ...comment, comment_fold_reason: reason } : comment]
        }),
      )
    }),
    posts_metrics: Promise.all([postsPromise, getPostMetricsByAnyCachedBatch(commentIds)]).then(
      ([posts, metrics]) => indexById(maskPlaceholderMetrics(posts, metrics)),
    ),
    post_elections: electionsPromise
      .then(groups => groups.post)
      .then(indexById)
      .then(elections => maybeSanitizeElections(currentUser, elections)),
    markdown_to_html: postsPromise.then(async posts => {
      const postsMap = indexById(posts)
      const entities = commentIds.flatMap(id => {
        const markdown = postsMap[id]?.markdown ?? ''
        return markdown ? [{ id, markdown, created_by_id: postsMap[id]?.created_by_id ?? '' }] : []
      })
      const adminIds = await getAdminUserIdsFromPosts(posts)
      return renderMarkdownBatch(entities, adminIds)
    }),
  }

  if (currentUser) {
    output.bookmarks = getBookmarksForEntities(currentUser, 'post', commentIds).then(b =>
      Object.keys(b).length > 0 ? b : undefined,
    )

    output.election_votes = Promise.all([postsPromise, moderationsPromise]).then(
      ([resolvedPosts, moderations]) =>
        getPostElectionVotesWithModerations(
          currentUser.id,
          resolvedPosts.flatMap(resolvedPost => (resolvedPost ? [resolvedPost.id] : [])),
          moderations,
          'undefined',
        ),
    )

    if (isAdminUser(currentUser)) {
      output.post_moderations = moderationsPromise.then(indexPostModerationsByPostId)
      output.agent_moderation_elections = electionsPromise.then(groups =>
        indexById(groups.agent_moderation),
      )
    }
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})
