import * as Sentry from '@sentry/nextjs'
import { getPostDescendants } from '@/lib/api/server'
import { StreamingComments } from './streaming-comments'
import { canCurrentUserSeeDownvotes } from '@/lib/permissions/can-see-downvotes'
import type { User } from '@/types/user'
import type { Post } from '@/types/posts'
import type { Translator } from '@ts-shared/ui-messages'
import { PostComments } from '@/components/posts/post-comments'
import { PostCommentsSkeleton } from '@/components/posts/post-comments-skeleton'
import { renderAuthGatedStreaming } from '@/components/tags/render-auth-gated-streaming'
import type { PostsResponseBody } from '@/types/api-responses'

export function startPostComments(sourceId: string) {
  const request = getPostDescendants(sourceId)
  // Observe failures even when a route gate exits before anyone awaits the request.
  // Keep the original promise so each viewer path can handle the error locally.
  void request.catch((err: unknown) => {
    Sentry.captureException(err, { tags: { context: 'post-comments' } })
  })
  return request
}

export async function renderPostComments(
  sourceId: string,
  comments: Promise<PostsResponseBody>,
  root: Post,
  rootPostType: string,
  currentUser: User | null,
  t: Translator,
  heading?: string,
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
    dataPromise: comments,
    renderLoggedOut: data => (
      <PostComments
        {...props}
        heading={heading}
        data={data}
      />
    ),
    renderStreaming: (
      <StreamingComments
        comments={comments}
        props={props}
        error={error}
      />
    ),
    loadingFallback: <PostCommentsSkeleton />,
    errorFallback: error,
  })
}
