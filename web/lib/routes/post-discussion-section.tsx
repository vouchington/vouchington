import { PostDetailTabs } from '@/components/posts/post-detail-tabs'
import { renderPostComments } from './post-comments-section'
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
  if (communityReviewState === 'community_removed' || communityReviewState === 'community_rejected')
    return null
  return (
    <>
      <PostDetailTabs
        activeTab='comments'
        commentCount={comments ? (metrics?.count.descendants ?? 0) : null}
        postType={slug}
        postId={post.slug || post.id}
        isAuthenticated={!!currentUser}
      />
      {comments && (await renderPostComments(id, comments, post, slug, currentUser, t))}
    </>
  )
}
