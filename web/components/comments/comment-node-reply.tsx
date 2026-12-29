'use client'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { CommentReplyForm } from './comment-reply-form'
import type { CommentNodeProps } from './comment-node-types'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CommentNodeReplyForm({
  onCommentAdded,
  onToggleReply,
  parentUnavailable,
  postId,
  quoteMarkdown,
  rootPostId,
}: Pick<CommentNodeProps, 'onCommentAdded' | 'onToggleReply' | 'quoteMarkdown' | 'rootPostId'> & {
  parentUnavailable: boolean
  postId: string
}) {
  const t = useTranslations()
  return (
    <div className='mb-3'>
      {parentUnavailable && (
        <Alert className='mb-2'>
          <AlertDescription>{t('shared.comments.parentUnavailable')}</AlertDescription>
        </Alert>
      )}
      <CommentReplyForm
        parentUnavailable={parentUnavailable}
        parentId={postId}
        rootId={rootPostId}
        onSuccess={(newComment, html) => {
          onCommentAdded(postId, newComment, html)
        }}
        onSavedClose={() => onToggleReply(null)}
        onCancel={() => onToggleReply(null)}
        showCancel
        placeholder={t('extracted.comments.commentNodeReply.writeAReply_de9ef972')}
        initialMarkdown={quoteMarkdown}
      />
    </div>
  )
}
