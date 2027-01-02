import { DiscussionTabs } from '@/components/posts/discussion-tabs'
import { isCommentsTabAlone } from '@/components/posts/post-detail-tab-visibility'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { formatCappedCount } from '@/lib/users/format-capped-count'
import { renderPostComments } from './post-comments-section'
import { isReadOnlyCommunityReview } from '@/lib/post-editability'
import type { User } from '@/types/user'
import type { Post } from '@/types/posts'
import type { Translator } from '@ts-shared/ui-messages'
import type { PostResponseBody, PostsResponseBody } from '@/types/api-responses'

/**
 * The tabs and comment thread under a post. An unpublished post's comments are not shown, so its
 * author gets the tabs alone, without the Comments tab. A rejected post's author, and a moderator
 * reading a removed post, can act on nothing under it, so get neither.
 */
export async function renderPostDiscussion(
  {
    id,
    post,
    slug,
    comments,
    communityReviewState,
  }: {
    id: string
    post: Post
    slug: string
    comments: Promise<PostsResponseBody> | null
    communityReviewState: PostResponseBody['community_review_state']
  },
  {
    currentUser,
    t,
    metrics,
  }: { currentUser: User | null; t: Translator; metrics: PostResponseBody['post_metrics'] },
) {
  if (isReadOnlyCommunityReview(communityReviewState)) return null
  const commentCount = comments ? (metrics?.count.descendants ?? 0) : null
  const isAuthenticated = !!currentUser
  const commentsHeading = isCommentsTabAlone({ commentCount, isAuthenticated })
    ? t('extracted.posts.postDetailTabs.commentsCount_147198f2', {
        count: formatCappedCount(
          commentCount ?? 0,
          metrics?.count_capped.descendants ?? false,
          await getResolvedUiLocale(),
        ),
      })
    : undefined
  return (
    <DiscussionTabs
      audience={{ privacy: post.privacy, broadcast: post.broadcast, archived_at: post.archived_at }}
      snapshot={{
        count: commentCount,
        capped: metrics?.count_capped.descendants ?? false,
        updatedAt: metrics?.updated_at,
      }}
      postType={slug}
      postId={post.slug || post.id}
      isAuthenticated={isAuthenticated}
    >
      {comments &&
        (await renderPostComments(id, comments, post, slug, currentUser, t, commentsHeading))}
    </DiscussionTabs>
  )
}
