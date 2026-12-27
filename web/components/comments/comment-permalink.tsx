import { CommentReveals, PermalinkComment } from './comment-fold'
import { foldedCommentIds, omitFoldedQuotes } from './comment-quotes'
import Link from 'next/link'
import { MARKDOWN_CONTENT_FEATURES_RICH } from '@/components/shared/markdown-content-features'
import { MarkdownContent } from '@/components/shared/markdown-content'
import { PostComments } from '@/components/posts/post-comments'
import { PostContentText } from '@/components/posts/post-content-text'
import { CommentAncestorTrail } from './comment-ancestor-trail'
import { CommentPendingReviewLabel } from './comment-pending-review-label'
import type { PostsResponseBody } from '@/types/api-responses'
import type { Post } from '@/types/posts'
import { getEffectiveContentLanguage } from '@ts-shared/languages/content-languages'
import type { getTranslations } from '@/lib/i18n/get-translations'

function getCommentAuthor(post: Post, t: Awaited<ReturnType<typeof getTranslations>>) {
  if (post.placeholder_state === 'unmoderated')
    return t('extracted.comments.commentPermalink.pendingReview_f1c45f3f')
  if (post.deleted_at) return t('extracted.comments.commentPermalink.deleted_dd5f43ed')
  const authorLabel = post.created_by?.display_account?.name || post.created_by?.username
  if (authorLabel) return authorLabel
  if (post.is_anonymous) return t('extracted.comments.commentPermalink.anonymous_e7a8aa2d')
  return t('extracted.comments.commentPermalink.deleted_dd5f43ed')
}

interface CommentPermalinkProps {
  targetCommentId: string
  rootPostId: string
  rootPostType: string
  rootPost: Post
  ancestors: PostsResponseBody
  descendants: PostsResponseBody | null
  streamedReplies?: React.ReactNode
  isAdmin: boolean
  hideDownCount: boolean
  t: Awaited<ReturnType<typeof getTranslations>>
}

export function CommentPermalink({
  targetCommentId,
  rootPostId,
  rootPostType,
  rootPost,
  ancestors,
  descendants,
  streamedReplies,
  isAdmin,
  hideDownCount,
  t,
}: CommentPermalinkProps) {
  const targetPost = ancestors.posts?.[targetCommentId]
  const folded = foldedCommentIds(ancestors.posts)
  const targetHtml = ancestors.markdown_to_html?.[targetCommentId] ?? ''
  const rootPostPathId = rootPost.slug || rootPost.id
  const rootPostTitleText = rootPost.title || rootPost.markdown.slice(0, 80)
  const hasAuthoredTitle = Boolean(rootPostTitleText.trim())
  const rootPostTitle =
    rootPostTitleText || t('extracted.comments.commentPermalink.untitledPost_2e2fc1fc')

  return (
    <CommentReveals
      folded={folded}
      key={targetCommentId}
    >
      <div className='space-y-4'>
        <h1 className='text-2xl font-bold'>
          {t('extracted.comments.commentPermalink.commentOnTitle_02b6af38', {
            title: rootPostTitle,
          })}
        </h1>
        {/* Root post link */}
        <div className='rounded-md border p-4 text-sm'>
          <Link
            prefetch={false}
            href={`/${rootPostType}/${rootPostPathId}`}
            className='font-medium text-blue-600 hover:underline dark:text-blue-400'
            data-pw='comment-permalink-root-link'
          >
            ←{' '}
            <PostContentText
              as='span'
              content={
                hasAuthoredTitle
                  ? {
                      text: rootPostTitleText,
                      declared_language: rootPost.declared_language,
                      lingua_rs_detected_language: rootPost.lingua_rs_detected_language,
                    }
                  : null
              }
              fallback={rootPostTitle}
            />
          </Link>
        </div>

        <CommentAncestorTrail
          targetCommentId={targetCommentId}
          rootPostId={rootPostId}
          rootPostPath={`/${rootPostType}/${rootPostPathId}`}
          initialAncestors={ancestors}
        />

        {/* Target comment */}
        {targetPost && (
          <div className='rounded-md border-2 border-primary p-4'>
            <PermalinkComment
              id={targetPost.id}
              reason={targetPost.is_anonymous ? undefined : targetPost.comment_fold_reason}
            >
              <div className='mb-2 text-xs text-muted-foreground'>
                <span className='font-medium text-foreground'>
                  {getCommentAuthor(targetPost, t)}
                </span>
              </div>
              {targetPost.deleted_at || targetPost.placeholder_state ? (
                <p className='italic text-muted-foreground'>{getCommentAuthor(targetPost, t)}</p>
              ) : (
                <>
                  <CommentPendingReviewLabel post={targetPost} />
                  <MarkdownContent
                    html={omitFoldedQuotes(targetHtml, folded)}
                    className='prose prose-sm max-w-none dark:prose-invert'
                    features={MARKDOWN_CONTENT_FEATURES_RICH}
                    lang={getEffectiveContentLanguage({
                      declaredLanguage: targetPost.declared_language,
                      detectedLanguage: targetPost.lingua_rs_detected_language,
                    })}
                  />
                </>
              )}
            </PermalinkComment>
          </div>
        )}

        {/* Descendants */}
        {descendants ? (
          <PostComments
            data={descendants}
            descendantsSourceId={targetCommentId}
            rootPostId={rootPostId}
            rootPostSlug={rootPost.slug}
            rootPostType={rootPostType}
            rootLockedAt={rootPost.locked_at ?? null}
            isAdmin={isAdmin}
            hideDownCount={hideDownCount}
          />
        ) : (
          streamedReplies
        )}
      </div>
    </CommentReveals>
  )
}
