import { getRecommendationReviewerUsers } from '@services/topic-recommendations/reviewer-users'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import { getPostElectionVotesByUser } from '@services/elections-votes/post'
import { maybeSanitizeElection } from '@services/elections-votes/shared/sanitize-election'
import { getPostElectionByIdCachedBatch, getPostMetricsByAnyCached } from '@services/entity-fetch'
import renderMarkdown from '@services/markdown'
import { getAdminUserIdsFromPosts } from '@services/markdown/admin-users'
import { listProfileLinks } from '@services/my'
import { getCommunityMember } from '@services/communities/members/get'
import { getPostCommunitiesRecord } from '@services/communities/post-communities-record'
import { getCommunityPostReview } from '@services/communities/publications/get'
import type { CommunityMemberRole } from '@services/communities/types'
import {
  getRequestedPostReadState,
  maskPlaceholderMetrics,
  currentUserCanDeletePost,
  currentUserCanLockPost,
  currentUserCanUnpublishFromCommunity,
  currentUserCanUpdatePost,
  isPostContentEditable,
} from '@services/posts'
import { labelAndMaskPosts } from '@services/content-provenance'
import { getUrlEmbedByUrlId } from '@services/rss-feed-items'
import { getPostHackerNewsDetails } from '@services/urls/hacker-news-sidecars'
import { DELETED_USER_ID, getUserMarkdown, isAdminUser, isFollowingUser } from '@services/users'
import { userTag } from '@ts-shared/cache/cache-tags'
import app from '../../../app.mts'
import { setPublicCacheHeaders } from '../../../cache-headers.mts'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../../response-helpers.mts'
import { getRouteAccessPost, getRoutePostByAnyCached } from '@services/posts/route-access'
import { getAnonymousPostSnapshotByAnyCached } from '@services/posts/anonymous-snapshot'
import { nativePostResponse } from '../../../native-experience-response.mts'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import { readExperienceSeries } from '@services/posts/experience-series-read'

app.route('/api/v1/posts/:idOrSlug').get(async (ctx: Context) => {
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/posts/:idOrSlug')
  validateRequestContract(ctx, 'GET:/api/v1/posts/:idOrSlug', { path: ctx.params })
  const { post, readState } = currentUser
    ? await (async () => {
        const { post: loadedPost, root } = await getRoutePostByAnyCached(ctx.params.idOrSlug!, {
          includeDeleted: true,
        })
        if (!loadedPost || !(await getRouteAccessPost(loadedPost, root)))
          return { post: null, root: null, readState: null }
        return {
          post: loadedPost,
          root,
          readState: await getRequestedPostReadState(
            currentUser,
            loadedPost,
            loadedPost.root_post_id ? root : null,
          ),
        }
      })()
    : await getAnonymousPostSnapshotByAnyCached(ctx.params.idOrSlug!)
  ctx.assert(post, 404, 'Post not found')
  ctx.assert(readState, 404, 'Post not found')

  ctx.set('Cache-Control', 'private, no-store')
  if (!currentUser && post.post_type !== 'experience') setPublicCacheHeaders(ctx)
  if (readState === 'placeholder') {
    // A deleted or unmoderated comment with a valid reply below it: its place in the thread only.
    if (ctx.req.method === 'HEAD') {
      ctx.response.empty()
      return
    }
    const [maskedPlaceholder] = await labelAndMaskPosts([post], currentUser)
    ctx.setType('json')
    await ctx.pipeline(
      streamJsonObject({
        post: nativePostResponse(ctx, maskedPlaceholder),
        html: '',
        author_aside: null,
        post_metrics: getPostMetricsByAnyCached(post.id).then(
          metrics => maskPlaceholderMetrics([maskedPlaceholder], [metrics])[0] ?? null,
        ),
      }),
    )
    return
  }

  const authorId =
    !post.is_anonymous && post.created_by_id && post.created_by_id !== DELETED_USER_ID
      ? post.created_by_id
      : null
  if (authorId) ctx.set('Cache-Tag', userTag(authorId))
  if (ctx.req.method === 'HEAD') {
    ctx.response.empty()
    return
  }

  const adminIds = await getAdminUserIdsFromPosts([post])
  const isAdmin = post.created_by_id ? adminIds.has(post.created_by_id) : false
  const isAuthorAdmin = authorId ? adminIds.has(authorId) : false

  const authorBioPromise = authorId ? getUserMarkdown(authorId) : Promise.resolve(null)
  const profileLinksPromise = authorId ? listProfileLinks(authorId) : Promise.resolve([])
  const isFollowingPromise =
    currentUser && authorId && currentUser.id !== authorId
      ? isFollowingUser(currentUser.id, authorId)
      : Promise.resolve(false)

  const bioHtmlPromise = authorBioPromise.then(bio =>
    bio?.markdown
      ? renderMarkdown(bio.markdown, {
          allowHtml: isAuthorAdmin,
          nofollowLinks: !isAuthorAdmin,
          proxyImages: true,
        })
      : '',
  )

  const communityMemberPromise =
    currentUser && post.community_id
      ? getCommunityMember(post.community_id, currentUser.id)
      : Promise.resolve(null)

  const [html, authorAboutHtml, profileLinks, isFollowing, communityMembership, authorBio] =
    await Promise.all([
      post.markdown
        ? renderMarkdown(post.markdown, {
            allowHtml: isAdmin,
            nofollowLinks: !isAdmin,
            proxyImages: true,
          })
        : '',
      bioHtmlPromise,
      profileLinksPromise,
      isFollowingPromise,
      communityMemberPromise,
      authorBioPromise,
    ])

  const communityMemberRole: CommunityMemberRole | null = communityMembership?.role ?? null

  const maskedPost = (await labelAndMaskPosts([post], currentUser))[0]!
  const canUpdatePost = currentUserCanUpdatePost(currentUser, post)
  const canDelete = currentUserCanDeletePost(currentUser, post, { communityMemberRole })
  const canUnpublishFromCommunity = currentUserCanUnpublishFromCommunity(currentUser, post, {
    communityMemberRole,
  })
  const canLock = currentUserCanLockPost(currentUser, post, { communityMemberRole })

  const postResponse: Record<string, unknown> = { ...maskedPost }
  const includeSeries = post.post_type === 'experience' && !isNativeClientTransportRequest(ctx.req)
  const seriesPromise = includeSeries
    ? readExperienceSeries(currentUser, [post.id], 'detail')
    : null
  if (includeSeries && currentUser?.id === post.created_by_id && !post.archived_at) {
    postResponse.can_add_experience_follow_up = true
  }
  if (canUpdatePost) {
    const contentEditNow = Date.now()
    postResponse.can_edit_content = isPostContentEditable(currentUser!, post, contentEditNow)
  }
  if (canDelete) postResponse.can_delete = true
  if (canUnpublishFromCommunity) {
    const review = await getCommunityPostReview(post.community_id!, post.id)
    if (review?.approved_at && !review.rejected_at && !review.unpublished_at) {
      postResponse.can_unpublish_from_community = true
    }
  }
  if (canLock) postResponse.can_lock = true

  const output: Record<string, unknown> = {
    post: seriesPromise
      ? seriesPromise.then(rows => ({
          ...postResponse,
          ...(canUpdatePost && rows.length > 0 && { experience_series_anonymity_locked: true }),
          experience_series_neighbors: {
            previous: rows
              .filter(row => row.direction === 'previous')
              .flatMap(({ id, title, slug }) =>
                id !== null && title !== null ? [{ id, title, slug }] : [],
              ),
            next: rows
              .filter(row => row.direction === 'next')
              .flatMap(({ id, title, slug }) =>
                id !== null && title !== null ? [{ id, title, slug }] : [],
              ),
          },
        }))
      : nativePostResponse(ctx, postResponse),
    html,
    author_aside: authorId
      ? {
          about_html: authorAboutHtml,
          lingua_rs_detected_language: authorBio?.lingua_rs_detected_language ?? null,
          profile_links: profileLinks,
          is_following: isFollowing,
        }
      : null,
    // The post is already resolved. Key metrics by that id so slug requests share the
    // entry list hydration and invalidation already use, instead of a separate slug lookup.
    post_metrics: getPostMetricsByAnyCached(post.id),
    post_election: getPostElectionByIdCachedBatch([post.id])
      .then(elections => elections[0] ?? null)
      .then(election => maybeSanitizeElection(currentUser, election)),
    communities: getPostCommunitiesRecord([post]),
    post_hacker_news_references: getPostHackerNewsDetails([post.id]),
  }

  output.users = getRecommendationReviewerUsers([post])
  if (currentUser) {
    output.bookmarks = getBookmarksForEntities(currentUser, 'post', [post.id]).then(b =>
      Object.keys(b).length > 0 ? b : undefined,
    )
    output.election_vote = getPostElectionVotesByUser(currentUser.id, [post.id]).then(
      votes => votes[0] ?? null,
    )
  }

  // Link posts carry a URL embed sidecar with display metadata; raw crawl fields are administrator-only.
  if (post.post_type === 'link' && post.url_id) {
    output.link_embed = getUrlEmbedByUrlId(
      post.url_id,
      {},
      isAdminUser(currentUser) ? 'administrator' : 'public',
    )
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})
