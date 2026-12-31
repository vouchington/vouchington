import { primaryTopicOf } from './primary-topic'
import { getPostTitle } from '@/lib/post-title'
import { getTopicDisplayTitle } from '@/lib/topics/display-name'
import { getPostCollectionLabel } from './post-collection-label'
import { EntityViewTracker } from '@/components/shared/entity-view-tracker'
import { Suspense } from 'react'
import { notFound } from 'next/navigation'

import { PageWithAside } from '@/components/page-with-aside'
import { PostDetailAside } from '@/components/posts/post-detail-aside'
import { startPostComments } from './post-comments-section'
import { renderPostDiscussion } from './post-discussion-section'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { PostDetail } from '@/components/posts/post-detail'
import { ExperienceSeriesPanel } from '@/components/posts/experience-series-panel'
import { ReviewLinkedExperiences } from '@/components/posts/review-linked-experiences'
import { ReviewReferralPrograms } from '@/components/posts/review-referral-programs'
import { ReviewDisputeEntry } from '@/components/disputes/review-dispute-entry'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { getPost } from '@/lib/api/server'
import { loadPostCommunityPinState } from '@/lib/routes/post-community-pin-state'
import { buildPostDetailMetadata } from '@/lib/routes/post-detail-metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { canCurrentUserSeeDownvotes } from '@/lib/permissions/can-see-downvotes'
import { contentLanguageOf } from '@ts-shared/languages/content-languages'
import { createExcerpt } from '@vouchington/utils/seo-metadata'
import { buildCommentsForSchema, buildInteractionStats } from '@/lib/seo/post-schema-helpers'
import { createPostSchema } from '@/lib/seo/post-schema'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { buildPlacementImagePath } from '@/lib/utils/image-url'
import { getSchemaOrgType } from '@/lib/seo/schema-org-types'
import { communityHref, topicHref, userHref } from '@/lib/links/entity-href'
import { getPostCollectionPath, getPostPath, getPostSchemaKind } from '@/lib/post-helpers'
import { isReadOnlyCommunityReview } from '@/lib/post-editability'
import type { PostType } from '@/types/posts'

type DetailPageProps = { params: Promise<{ id: string }> }

export function createPostDetailPage(postType: PostType, slug: string) {
  async function generateMetadata({ params }: DetailPageProps) {
    const { id } = await params
    return buildPostDetailMetadata({ id, postType, slug })
  }

  async function PostDetailRoutePage({ params }: DetailPageProps) {
    const { id } = await params
    const postResponse = await getPost(id)
    if (!postResponse) notFound()
    const post = postResponse.post
    if (post.post_type !== postType) notFound()
    const bookmark = postResponse.bookmarks?.[post.id] ?? {}
    const schemaKind = getPostSchemaKind(slug)
    const isDiscussionPost = schemaKind === 'discussion' || schemaKind === 'experience'
    const firstRating = post.review_topic_ratings?.[0]
    const postCommunity = post.community_id
      ? (postResponse.communities?.[post.community_id] ?? post.community)
      : null
    // The page omits discussion while a post is unpublished or rejected; a held post may already have comments.
    // A read-only rejected or removed post gets no dispute entry either.
    const communityReviewState = postResponse.community_review_state
    const communityRejectionReason = postResponse.community_rejection_reason
    const comments = communityReviewState ? null : startPostComments(id)
    const isReadOnly = isReadOnlyCommunityReview(communityReviewState)
    const [currentUser, t] = await Promise.all([getCurrentUser(), getTranslations()])
    const descendants = currentUser ? null : await comments
    const pinState =
      currentUser && postCommunity
        ? loadPostCommunityPinState(
            postCommunity,
            post.id,
            currentUser.roles.includes('administrator'),
          )
        : undefined
    const metrics = postResponse.post_metrics
    const election = postResponse.post_election
    const authorAside = postResponse.author_aside ?? null
    const reviewedTopics =
      postType === 'review'
        ? (post.review_topic_ratings ?? []).flatMap(r => (r.topic ? [r.topic] : []))
        : []
    const primaryTopic = primaryTopicOf(post)
    // Community posts use the community crumb as the intent slot. Home stays for anonymous visitors.
    const breadcrumbItems = buildBreadcrumbsForPath(getPostPath(slug, post), {
      intentCrumbOverride: postCommunity
        ? { name: postCommunity.name, path: communityHref(postCommunity) }
        : undefined,
      isAuthenticated: !!currentUser,
      userRoles: currentUser?.roles ?? [],
      tail: [
        ...(postCommunity
          ? []
          : primaryTopic
            ? [
                {
                  name: getTopicDisplayTitle(primaryTopic),
                  path: topicHref(primaryTopic),
                },
              ]
            : []),
        { name: getPostCollectionLabel(slug, t), path: getPostCollectionPath(slug) },
        { name: getPostTitle(post, t), path: getPostPath(slug, post) },
      ],
    })
    return (
      <PageWithAside
        aside={
          <PostDetailAside
            t={t}
            post={post}
            authorAside={authorAside}
            hackerNewsReferences={postResponse.post_hacker_news_references?.[post.id]}
            communityReviewState={communityReviewState}
          />
        }
        showFooter={false}
      >
        <div className='space-y-4'>
          <EntityViewTracker
            kind='post'
            id={post.id}
          />
          <AnonymousStructuredDataScript
            data={createPostSchema({
              kind: schemaKind,
              title: getPostTitle(post, t),
              description: createExcerpt(postResponse.html ?? post.markdown),
              path: getPostPath(slug, post),
              createdAt: post.created_at,
              updatedAt: post.updated_at,
              authorName: post.is_anonymous
                ? undefined
                : post.created_by?.display_account?.name || post.created_by?.username || undefined,
              authorUrl: post.created_by ? userHref(post.created_by) : undefined,
              imagePath: buildPlacementImagePath(post.images?.[0]),
              reviewRating: firstRating?.rating,
              itemName: firstRating?.topic?.name ?? primaryTopic?.name,
              comments:
                isDiscussionPost && descendants ? buildCommentsForSchema(descendants) : undefined,
              interactionStats: buildInteractionStats(election, metrics),
              inLanguage: contentLanguageOf(post),
              itemReviewedType: firstRating?.category_slug
                ? getSchemaOrgType([firstRating.category_slug])
                : undefined,
            })}
          />
          {breadcrumbItems.length > 0 && (
            <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
          )}
          <Breadcrumbs items={breadcrumbItems} />
          <PostDetail
            post={post}
            election={election}
            existingVoteChoice={postResponse.election_vote?.choice}
            html={postResponse.html}
            hideDownCount={!canCurrentUserSeeDownvotes(currentUser)}
            initialSubscribed={bookmark.subscribe === true}
            initialSaved={bookmark.save === true}
            initialHidden={bookmark.hide === true}
            initialRead={bookmark.read === true}
            community={postCommunity}
            pinState={pinState}
            linkEmbed={postResponse.link_embed}
            communityReviewState={communityReviewState}
            communityRejectionReason={communityRejectionReason}
          />
          <ReviewReferralPrograms
            t={t}
            post={post}
          />
          <ExperienceSeriesPanel
            post={post}
            t={t}
          />
          <ReviewLinkedExperiences
            experiences={postResponse.review_linked_experiences}
            t={t}
          />
          {!isReadOnly && currentUser != null && reviewedTopics.length > 0 && (
            <Suspense fallback={null}>
              <ReviewDisputeEntry
                postId={post.id}
                reviewedTopics={reviewedTopics}
              />
            </Suspense>
          )}
          {await renderPostDiscussion(
            { id, post, slug, comments, communityReviewState },
            { currentUser, t, metrics },
          )}
        </div>
      </PageWithAside>
    )
  }
  return { generateMetadata, default: PostDetailRoutePage }
}
