import { PostModerationState, type PinState } from './post-moderation-state'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { getContentLanguageDir } from '@ts-shared/languages/content-languages'
import { PostContentText } from '@/components/posts/post-content-text'
import type { Post, PostCommunity } from '@/types/posts'
import type { PostResponseBody } from '@/types/api-responses'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import { PostDetailBadges, type PostDetailBadgeLabels } from './post-detail-badges'
import { hasPostOverflowActions } from './post-detail-overflow-guard'
import { PostDetailOverflowLazy } from './post-detail-overflow-lazy'
import { getPostDetailTitle } from './post-detail-title'

export function PostDetailHeading({
  post,
  labels,
  community,
  isCommunityMod,
  isPostPinned,
  pinState,
  isOwner,
  isAdmin,
  currentUserId,
  communityReviewState,
  children,
}: {
  post: Post
  labels: {
    untitled: string
    badges: PostDetailBadgeLabels
    ratingAriaLabel: (name: string, rating: number) => string
  }
  community?: PostCommunity | null
  isCommunityMod?: boolean
  isPostPinned?: boolean
  pinState?: Promise<PinState>
  isOwner: boolean
  isAdmin: boolean
  currentUserId: string | null
  communityReviewState?: PostResponseBody['community_review_state']
  children: ReactNode
}) {
  const { trimmedTitle, hasAuthoredTitle, heading, contentLanguage } = getPostDetailTitle(
    post,
    labels.untitled,
  )
  const isAuthenticated = currentUserId != null
  const reviewTopicIds = new Set((post.review_topic_ratings ?? []).map(r => r.topic_id))
  const categoryTopics = (post.post_related_topics ?? [])
    .filter(t => !reviewTopicIds.has(t.id))
    .slice(0, 5)
  const overflowVisible = hasPostOverflowActions(
    { ...post, community_review_state: communityReviewState },
    { isAuthenticated, isOwner, isAdmin, currentUserId },
  )

  return (
    <>
      {overflowVisible ? (
        <PostModerationState
          pending={pinState}
          initial={{ isCommunityMod, isPostPinned }}
        >
          {state => (
            <PostDetailOverflowLazy
              post={{
                id: post.id,
                slug: post.slug,
                title: trimmedTitle,
                clearance_status: post.clearance_status,
                archived_at: post.archived_at,
                post_type: post.post_type,
                privacy: post.privacy,
                broadcast: post.broadcast,
                created_by_id: post.created_by_id,
                can_edit_content: post.can_edit_content,
                can_delete: post.can_delete,
                removed_from_community: post.removed_from_community,
                can_lock: post.can_lock,
                can_unpublish_from_community: post.can_unpublish_from_community,
                community_id: post.community_id,
                community_review_state: communityReviewState,
                locked_at: post.locked_at,
              }}
              // null = route explicitly says no community; undefined = prop omitted, fall back to post.community
              communitySlug={(community !== undefined ? community : post.community)?.slug}
              isCommunityMod={state.isCommunityMod}
              isPostPinned={state.isPostPinned}
              className='absolute right-2 top-2 z-20'
            />
          )}
        </PostModerationState>
      ) : null}
      <div className='space-y-4'>
        <h1
          className={`text-xl font-bold tracking-tight sm:text-2xl${overflowVisible ? ' pr-14' : ''}`}
          data-pw='post-detail-heading'
          lang={hasAuthoredTitle ? (contentLanguage ?? '') : undefined}
          dir={hasAuthoredTitle ? getContentLanguageDir(contentLanguage) : undefined}
        >
          {post.post_type !== 'comment' ? (
            <PostContentText
              as={Link}
              href={getCanonicalPostPath(post)}
              prefetch={false}
              className='hover:underline focus-visible:underline'
              content={
                hasAuthoredTitle
                  ? {
                      text: trimmedTitle,
                      declared_language: post.declared_language,
                      lingua_rs_detected_language: post.lingua_rs_detected_language,
                    }
                  : null
              }
              fallback={heading}
            />
          ) : (
            heading
          )}
        </h1>
        <PostDetailBadges
          categoryTopics={categoryTopics}
          postType={post.post_type}
          broadcast={post.broadcast}
          privacy={post.privacy}
          locked={post.locked_at != null}
          reviewRatings={(post.review_topic_ratings ?? []).flatMap(rating =>
            rating.topic
              ? [
                  {
                    topicId: rating.topic_id,
                    topic: rating.topic,
                    rating: rating.rating,
                    ariaLabel: labels.ratingAriaLabel(rating.topic.name, rating.rating),
                  },
                ]
              : [],
          )}
          community={community !== undefined ? community : post.community}
          provenance={post.provenance}
          staffProvenance={post.staff_provenance}
          labels={labels.badges}
        />
        {children}
      </div>
    </>
  )
}
