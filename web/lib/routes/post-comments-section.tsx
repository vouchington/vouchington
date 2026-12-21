import { StreamingComments } from '@/components/posts/streaming-comments'
import { canCurrentUserSeeDownvotes } from '@/lib/permissions/can-see-downvotes'
import type { User } from '@/types/user'
import type { Post } from '@/types/posts'
import type { Translator } from '@ts-shared/ui-messages'
import { PostComments } from '@/components/posts/post-comments'
import { PostCommentsSkeleton } from '@/components/posts/post-comments-skeleton'
import { renderAuthGatedStreaming } from '@/components/tags/render-auth-gated-streaming'
import type { PostsResponseBody } from '@/types/api-responses'

export async function renderPostComments(
  sourceId: string,
  anonymousData: PostsResponseBody | null,
  root: Post,
  rootPostType: string,
  currentUser: User | null,
  t: Translator,
) {
  const props = {
    rootPostId: root.id,
    rootPostSlug: root.slug,
    rootPostType,
    rootLockedAt: root.locked_at ?? null,
    descendantsSourceId: sourceId === root.slug ? root.id : sourceId,
    isAdmin: currentUser?.roles.includes('administrator') ?? false,
    hideDownCount: !canCurrentUserSeeDownvotes(currentUser),
  }
  const error = (
    <div
      role='alert'
      className='text-sm text-destructive'
    >
      <h2>{t('extracted.comments.commentTree.comments_355f79f2')}</h2>
      {t('extracted.app.error.somethingWentWrong_ab827e3f')}
    </div>
  )
  return renderAuthGatedStreaming({
    isAuthenticated: !!currentUser,
    dataPromise: Promise.resolve(anonymousData),
    renderLoggedOut: data =>
      data && (
        <PostComments
          {...props}
          data={data}
        />
      ),
    renderStreaming: (
      <StreamingComments
        sourceId={sourceId}
        props={props}
        error={error}
      />
    ),
    loadingFallback: <PostCommentsSkeleton />,
    errorFallback: error,
  })
}
