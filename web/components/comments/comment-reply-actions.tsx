'use client'

import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CommentReplyActions({
  canSubmit,
  isSubmitting,
  showPreview,
  onTogglePreview,
  showCancel,
  onCancel,
}: {
  canSubmit: boolean
  isSubmitting: boolean
  showPreview: boolean
  onTogglePreview: () => void
  showCancel: boolean
  onCancel?: () => void
}) {
  const t = useTranslations()
  return (
    <div className='flex items-center gap-2'>
      <Button
        type='submit'
        size='sm'
        loading={isSubmitting}
        disabled={!canSubmit || isSubmitting}
        data-pw='comment-reply-submit'
      >
        {isSubmitting
          ? t('extracted.comments.commentReplyForm.posting_e24da73e')
          : t('extracted.comments.commentReplyForm.reply_c253f451')}
      </Button>
      <Button
        data-pw='comment-reply-form-edit'
        type='button'
        variant='ghost'
        size='sm'
        disabled={isSubmitting}
        onClick={onTogglePreview}
      >
        {showPreview
          ? t('extracted.comments.commentReplyForm.edit_464c4ffd')
          : t('extracted.comments.commentReplyForm.preview_324b134f')}
      </Button>
      {showCancel && onCancel && (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={isSubmitting}
          onClick={onCancel}
          data-pw='comment-reply-cancel'
        >
          {t('extracted.comments.commentReplyForm.cancel_19766ed6')}
        </Button>
      )}
    </div>
  )
}
