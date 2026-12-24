import { PostDetailTabs } from '@/components/posts/post-detail-tabs'
import { renderPostComments } from './post-comments-section'
import type { User } from '@/types/user'
import type { Post } from '@/types/posts'
import type { Translator } from '@ts-shared/ui-messages'
import type { PostResponseBody, PostsResponseBody } from '@/types/api-responses'

/**
 * The tabs and comment thread under a post. An unpublished post has no comments, so its author gets
 * the tabs alone, without the Comments tab.
 */
export async function renderPostDiscussion(
  sourceId: string,
  comments: Promise<PostsResponseBody> | null,
  post: Post,
  slug: string,
  currentUser: User | null,
  t: Translator,
  metrics: PostResponseBody['post_metrics'],
) {
  return (
    <>
      <PostDetailTabs
        activeTab='comments'
        commentCount={comments ? (metrics?.count.descendants ?? 0) : null}
        postType={slug}
        postId={post.slug || post.id}
        isAuthenticated={!!currentUser}
      />
      {comments && (await renderPostComments(sourceId, comments, post, slug, currentUser, t))}
    </>
  )
}
