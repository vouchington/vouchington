'use client'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { ReplyPostingChange } from './use-reply-quote'
import { CommentReplyForm } from './comment-reply-form'
import type { CommentNodeProps } from './comment-node-types'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CommentNodeReplyForm({
  onCommentAdded,
  onPostingChange,
  onToggleReply,
  parentUnavailable,
  postId,
  quoteMarkdown,
  rootPostId,
}: Pick<CommentNodeProps, 'onCommentAdded' | 'onToggleReply' | 'quoteMarkdown' | 'rootPostId'> & {
  onPostingChange: (posting: boolean) => void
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
      <ReplyPostingChange value={onPostingChange}>
        <CommentReplyForm
          parentUnavailable={parentUnavailable}
          parentId={postId}
          rootId={rootPostId}
          onSuccess={(newComment, html) => {
            onCommentAdded(postId, newComment, html)
            onToggleReply(null)
          }}
          onCancel={() => onToggleReply(null)}
          showCancel
          placeholder={t('extracted.comments.commentNodeReply.writeAReply_de9ef972')}
          initialMarkdown={quoteMarkdown}
        />
      </ReplyPostingChange>
    </div>
  )
}
