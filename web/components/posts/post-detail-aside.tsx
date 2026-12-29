import { PostRelatedPostsAside } from '@/components/tags/post-related-posts-aside'
import { PostRelatedTopicsAside } from '@/components/tags/post-related-topics-aside'
import { PostRelatedUrlsAside } from '@/components/tags/post-related-urls-aside'
import { HackerNewsReferencesAside } from '@/components/hacker-news/hacker-news-references-aside'
import type { HackerNewsReferenceDetail } from '@/types/hacker-news'
import { ContributeCtaAside } from '@/components/asides/contribute-cta-aside'
import PostFollowContext from '@/components/posts/post-follow-context'
import { PostReferralLinksAside } from '@/components/posts/post-referral-links-aside'
import { PostAuthorAside } from '@/components/posts/post-author-aside'
import type { Post, AuthorAside } from '@/types/posts'
import type { PostResponseBody } from '@/types/api-responses'
import { isReadOnlyCommunityReview } from '@/lib/post-editability'
import { SequentialSuspense } from '@/components/sequential-suspense'
import type { getTranslations } from '@/lib/i18n/get-translations'

interface PostDetailAsideProps {
  t: Awaited<ReturnType<typeof getTranslations>>
  post: Post
  authorAside: AuthorAside | null
  hackerNewsReferences?: HackerNewsReferenceDetail
  /**
   * Set while the post is unpublished or community-rejected. The author of an unpublished post may
   * tag it but not vote on its tags; the author of a rejected post, and a moderator reading a
   * removed post, are refused everything about its tags and followers.
   */
  communityReviewState?: PostResponseBody['community_review_state']
}

export function PostDetailAside({
  t,
  post,
  authorAside,
  hackerNewsReferences,
  communityReviewState,
}: PostDetailAsideProps) {
  const showVoting = !communityReviewState
  const showRelatedReads = !isReadOnlyCommunityReview(communityReviewState)
  return (
    <>
      {post.created_by && !post.is_anonymous && (
        <PostAuthorAside
          t={t}
          author={post.created_by}
          aside={authorAside}
          postType={post.post_type}
        />
      )}
      {/* Empty sections take no space. Keep later cards behind each pending read. */}
      <SequentialSuspense>
        {showRelatedReads && <PostFollowContext id={post.id} />}
        <PostReferralLinksAside post={post} />
        {showRelatedReads && (
          <PostRelatedTopicsAside
            post={post}
            showVoting={showVoting}
          />
        )}
        {showRelatedReads && (
          <PostRelatedPostsAside
            post={post}
            showVoting={showVoting}
          />
        )}
        {showRelatedReads && (
          <PostRelatedUrlsAside
            post={post}
            showVoting={showVoting}
          />
        )}
        <ContributeCtaAside />
        <HackerNewsReferencesAside
          postId={post.id}
          references={hackerNewsReferences}
        />
      </SequentialSuspense>
    </>
  )
}
