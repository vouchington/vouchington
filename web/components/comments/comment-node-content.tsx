'use client'

import { MARKDOWN_CONTENT_FEATURES_RICH } from '@/components/shared/markdown-content-features'
import { MarkdownContent } from '@/components/shared/markdown-content'
import { PostContentText } from '@/components/posts/post-content-text'
import type { Post } from '@/types/posts'
import { getEffectiveContentLanguage } from '@ts-shared/languages/content-languages'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CommentNodeContent({
  html,
  isDeleted,
  isUnmoderated = false,
  post,
}: {
  html: string | null
  isDeleted: boolean
  isUnmoderated?: boolean
  post: Post
}) {
  const t = useTranslations()
  const contentLanguage = getEffectiveContentLanguage({
    declaredLanguage: post.declared_language,
    detectedLanguage: post.lingua_rs_detected_language,
  })
  if (isDeleted || isUnmoderated)
    return (
      <p
        className='text-sm italic text-muted-foreground'
        data-pw='comment-deleted-placeholder'
      >
        {isDeleted
          ? t('extracted.comments.commentNodeContent.deleted_dd5f43ed')
          : t('extracted.comments.commentNodeContent.pendingReview_f1c45f3f')}
      </p>
    )
  // Only its author and staff get the text of a comment that is not cleared yet.
  const isPendingReview =
    post.clearance_status === 'pending' || post.clearance_status === 'in_review'
  return (
    <div
      className='mb-2 text-sm'
      data-pw='comment-node-content'
    >
      {isPendingReview && (
        <p
          className='text-xs text-muted-foreground'
          data-pw='comment-pending-review'
        >
          {t('extracted.comments.commentNodeContent.pendingReview_f1c45f3f')}
        </p>
      )}
      {html !== null ? (
        <MarkdownContent
          html={html}
          className='prose prose-sm max-w-none dark:prose-invert'
          features={MARKDOWN_CONTENT_FEATURES_RICH}
          lang={contentLanguage}
        />
      ) : (
        <PostContentText
          as='p'
          className='whitespace-pre-wrap'
          content={{
            text: post.markdown,
            declared_language: post.declared_language,
            lingua_rs_detected_language: post.lingua_rs_detected_language,
          }}
        />
      )}
    </div>
  )
}
