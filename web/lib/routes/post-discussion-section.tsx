import { PostDetailTabs } from '@/components/posts/post-detail-tabs'
import { renderPostComments } from './post-comments-section'
import type { User } from '@/types/user'
import type { Post } from '@/types/posts'
import type { Translator } from '@ts-shared/ui-messages'
import type { PostResponseBody, PostsResponseBody } from '@/types/api-responses'

/** The tabs and comment thread under a published post. */
export async function renderPostDiscussion(
  sourceId: string,
  comments: Promise<PostsResponseBody>,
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
        commentCount={metrics?.count.descendants ?? 0}
        postType={slug}
        postId={post.slug || post.id}
        isAuthenticated={!!currentUser}
      />
      {await renderPostComments(sourceId, comments, post, slug, currentUser, t)}
    </>
  )
}
