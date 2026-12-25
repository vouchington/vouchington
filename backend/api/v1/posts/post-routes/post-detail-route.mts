import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import { getPostElectionVotesByUser } from '@services/elections-votes/post'
import { maybeSanitizeElection } from '@services/elections-votes/shared/sanitize-election'
import { getPostElectionByIdCachedBatch, getPostMetricsByAnyCached } from '@services/entity-fetch'
import renderMarkdown from '@services/markdown'
import { getAdminUserIdsFromPosts } from '@services/markdown/admin-users'
import { getProfileLinksCached } from '@services/my'
import { getPostCommunitiesRecord } from '@services/communities/post-communities-record'
import type { CommunityMemberRole } from '@services/communities/types'
import {
  currentUserCanUpdatePost,
  getRequestedPostReadState,
  maskPlaceholderMetrics,
} from '@services/posts'
import { labelAndMaskPosts } from '@services/content-provenance'
import { getUrlEmbedByUrlId } from '@services/rss-feed-items'
import { getPostHackerNewsDetails } from '@services/urls/hacker-news-sidecars'
import { DELETED_USER_ID, isAdminUser, isFollowingUser } from '@services/users'
import { userTag } from '@ts-shared/cache/cache-tags'
import app from '../../../app.mts'
import { setPublicCacheHeaders } from '../../../cache-headers.mts'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../../response-helpers.mts'
import { getRouteAccessPost, getRoutePostByAnyCached } from '@services/posts/route-access'
import { getAnonymousPostSnapshotByAnyCached } from '@services/posts/anonymous-snapshot'
import { isReadOnlyCommunityReviewState } from '@services/communities/publications/author-review-state'
import { postDetailExperienceFields } from '../../../experience-series-response.mts'
import { reviewExperienceSidecars } from '@services/posts/review-experience-link-reads'
import {
  getPostDetailCommunityMember,
  getPostDetailCommunityReview,
  getPostDetailPermissions,
  getPostDetailUsers,
  getPostExperienceReferralTopics,
  renderPostAuthorBio,
} from '../post-detail-response-helpers.mts'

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
            { includeOwnUnapprovedCommunityPost: true, includeModeratedRemovedPost: true },
          ),
        }
      })()
    : await getAnonymousPostSnapshotByAnyCached(ctx.params.idOrSlug!)
  ctx.assert(post, 404, 'Post not found')
  ctx.assert(readState, 404, 'Post not found')
  ctx.set('Cache-Control', 'private, no-store')
  if (!currentUser && post.post_type !== 'experience' && post.post_type !== 'review')
    setPublicCacheHeaders(ctx)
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
        post: maskedPlaceholder,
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

  const adminIdsPromise = getAdminUserIdsFromPosts([post])
  const usersPromise = getPostDetailUsers(post, authorId)
  const authorBioPromise = usersPromise.then(users => users.author)
  const profileLinksPromise = authorId ? getProfileLinksCached(authorId) : Promise.resolve([])
  const isFollowingPromise =
    currentUser && authorId && currentUser.id !== authorId
      ? isFollowingUser(currentUser.id, authorId)
      : Promise.resolve(false)
  const bioHtmlPromise = renderPostAuthorBio(authorId, authorBioPromise, adminIdsPromise)
  const communityMemberPromise = getPostDetailCommunityMember(currentUser, post)

  const [
    html,
    authorAboutHtml,
    profileLinks,
    isFollowing,
    communityMembership,
    authorBio,
    referralTopics,
    communityReview,
  ] = await Promise.all([
    adminIdsPromise.then(adminIds => {
      const isAdmin = post.created_by_id ? adminIds.has(post.created_by_id) : false
      return post.markdown
        ? renderMarkdown(post.markdown, {
            allowHtml: isAdmin,
            nofollowLinks: !isAdmin,
            proxyImages: true,
          })
        : ''
    }),
    bioHtmlPromise,
    profileLinksPromise,
    isFollowingPromise,
    communityMemberPromise,
    authorBioPromise,
    getPostExperienceReferralTopics(post),
    getPostDetailCommunityReview(currentUser, post, communityMemberPromise),
  ])

  const communityMemberRole: CommunityMemberRole | null = communityMembership?.role ?? null

  const maskedPost = (await labelAndMaskPosts([post], currentUser))[0]!
  const canUpdatePost =
    !isReadOnlyCommunityReviewState(communityReview.state) &&
    currentUserCanUpdatePost(currentUser, post)
  const postResponse = {
    ...maskedPost,
    ...(await getPostDetailPermissions(
      currentUser,
      post,
      communityMemberRole,
      canUpdatePost,
      communityReview,
    )),
    ...(referralTopics.length && { experience_referral_topics: referralTopics }),
  }

  const output: Record<string, unknown> = {
    ...postDetailExperienceFields(currentUser, post, postResponse, {
      canUpdatePost,
      isUnpublished: communityReview.state !== null,
    }),
    html,
    author_aside: authorId
      ? {
          about_html: authorAboutHtml,
          lingua_rs_detected_language: authorBio?.lingua_rs_detected_language ?? null,
          profile_links: profileLinks,
          is_following: isFollowing,
        }
      : null,
    // Use the resolved id so slug requests share the metrics cache used by list hydration.
    post_metrics: getPostMetricsByAnyCached(post.id),
    post_election: getPostElectionByIdCachedBatch([post.id])
      .then(elections => elections[0] ?? null)
      .then(election => maybeSanitizeElection(currentUser, election)),
    communities: getPostCommunitiesRecord([post]),
    post_hacker_news_references: getPostHackerNewsDetails([post.id]),
    ...reviewExperienceSidecars(currentUser, post, canUpdatePost, communityReview.state),
    users: usersPromise.then(users => users.reviewers),
  }
  if (communityReview.state) output.community_review_state = communityReview.state
  if (communityReview.rejectionReason)
    output.community_rejection_reason = communityReview.rejectionReason
  if (currentUser) {
    output.bookmarks = getBookmarksForEntities(currentUser, 'post', [post.id]).then(b =>
      Object.keys(b).length > 0 ? b : undefined,
    )
    output.election_vote = getPostElectionVotesByUser(currentUser.id, [post.id]).then(
      votes => votes[0] ?? null,
    )
  }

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
