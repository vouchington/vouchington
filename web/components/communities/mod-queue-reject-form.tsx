'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  MODERATOR_REASON_MAX_LENGTH,
  STAFF_PRIVATE_NOTE_MAX_LENGTH,
} from '@/lib/api/client/community-post-decisions'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ModQueueRejectForm({
  bulkDisabled,
  isAutomodHeld = false,
  isPlatformRejected = false,
  isStaff,
  loading,
  onCancel,
  onReasonChange,
  onSubmit,
  postId,
  reason,
}: {
  bulkDisabled: boolean
  isAutomodHeld?: boolean
  isPlatformRejected?: boolean
  isStaff: boolean
  loading: boolean
  onCancel: () => void
  onReasonChange: (value: string) => void
  onSubmit: () => void
  postId: string
  reason: string
}) {
  const t = useTranslations()
  const maxLength = isStaff ? STAFF_PRIVATE_NOTE_MAX_LENGTH : MODERATOR_REASON_MAX_LENGTH
  const limitId = `rejection-limit-${postId}`
  const visibilityNoteId = `rejection-visibility-${postId}`
  const showAuthorSeesReason = !isStaff && !isAutomodHeld && !isPlatformRejected
  const describedBy = showAuthorSeesReason ? `${limitId} ${visibilityNoteId}` : limitId

  return (
    <div className='mt-4 space-y-3'>
      {isStaff ? (
        <Label htmlFor={`rejection-note-${postId}`}>
          {t('extracted.moderation.staffPrivateNote.privateNoteTheAuthorDoesNot_c5d20bca')}
        </Label>
      ) : null}
      <Textarea
        id={`rejection-note-${postId}`}
        aria-label={
          isStaff ? undefined : t('extracted.communities.modQueuePosts.rejectionReason_e5749926')
        }
        data-pw='mod-queue-rejection-reason'
        data-focus-confirm
        value={reason}
        readOnly={loading}
        onChange={event => onReasonChange(event.target.value)}
        maxLength={maxLength}
        aria-describedby={describedBy}
        placeholder={
          isStaff
            ? undefined
            : t('extracted.communities.modQueuePosts.reasonForRejectionOptional_e546287e')
        }
        rows={2}
      />
      <p
        id={limitId}
        className='text-sm text-muted-foreground'
      >
        {t('shared.characterLimit', { max: maxLength })}
      </p>
      {showAuthorSeesReason ? (
        <p
          id={visibilityNoteId}
          className='text-sm text-muted-foreground'
        >
          {t('moderation.rejectPost.authorSeesReason')}
        </p>
      ) : null}
      <UnsavedChangesGuard dirty={reason !== ''} />
      <div className='flex gap-2'>
        <Button
          size='sm'
          variant='destructive'
          loading={loading}
          disabled={bulkDisabled || loading}
          onClick={onSubmit}
          data-pw='mod-queue-reject-confirm'
        >
          {loading
            ? t('extracted.communities.modQueuePosts.rejecting_47f29154')
            : t('extracted.communities.modQueuePosts.confirmReject_48426f9f')}
        </Button>
        <Button
          data-pw='mod-queue-posts-cancel'
          size='sm'
          variant='outline'
          disabled={bulkDisabled}
          onClick={onCancel}
        >
          {t('extracted.communities.modQueuePosts.cancel_19766ed6')}
        </Button>
      </div>
    </div>
  )
}
