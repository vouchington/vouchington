'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useId } from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/lib/i18n/use-translations'

export type BulkReasonAuthorVisibility = 'none' | 'all' | 'waiting-only'

export function BulkRemovalReason({
  authorVisibility = 'none',
  commentsDropPrivateNote,
  publishedContentDropsReason,
  privateNoteMaxLength,
  reasonMaxLength,
  value,
  onChange,
}: {
  authorVisibility?: BulkReasonAuthorVisibility
  commentsDropPrivateNote: boolean
  publishedContentDropsReason: boolean
  privateNoteMaxLength?: number
  reasonMaxLength?: number
  value: string
  onChange?: (value: string) => void
}) {
  const t = useTranslations()
  const reasonId = useId()
  const limitId = useId()
  const visibilityNoteId = useId()
  const noticeId = useId()
  const maxLength = privateNoteMaxLength ?? reasonMaxLength
  const authorVisibilityNote =
    !privateNoteMaxLength && Boolean(reasonMaxLength)
      ? authorVisibility === 'all'
        ? t('moderation.rejectPost.authorSeesReason')
        : authorVisibility === 'waiting-only'
          ? t('moderation.bulkActionToolbar.waitingPostAuthorsSeeReason')
          : null
      : null
  const notice = commentsDropPrivateNote
    ? t('extracted.moderation.staffPrivateNote.selectedCommentsWillNotKeepThis_d24918cf')
    : publishedContentDropsReason
      ? t('moderation.bulkActionToolbar.reasonNotSavedForPublished')
      : null
  const describedBy = [
    maxLength ? limitId : null,
    authorVisibilityNote ? visibilityNoteId : null,
    notice ? noticeId : null,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      {privateNoteMaxLength ? (
        <Label htmlFor={reasonId}>
          {t('extracted.moderation.staffPrivateNote.privateNoteTheAuthorDoesNot_c5d20bca')}
        </Label>
      ) : null}
      <UnsavedChangesGuard dirty={value !== ''} />
      <Textarea
        id={reasonId}
        aria-label={
          privateNoteMaxLength
            ? undefined
            : t('extracted.moderation.bulkActionToolbar.bulkRemovalReason_63dd0b05')
        }
        aria-describedby={describedBy || undefined}
        value={value}
        onChange={event => onChange?.(event.target.value)}
        maxLength={maxLength}
        placeholder={
          privateNoteMaxLength
            ? undefined
            : t('extracted.moderation.bulkActionToolbar.reasonForRemovalOptional_5b4429e6')
        }
        rows={2}
      />
      {maxLength ? (
        <p
          id={limitId}
          className='text-sm text-muted-foreground'
        >
          {t('shared.characterLimit', { max: maxLength })}
        </p>
      ) : null}
      {authorVisibilityNote ? (
        <p
          id={visibilityNoteId}
          className='text-sm text-muted-foreground'
        >
          {authorVisibilityNote}
        </p>
      ) : null}
      {notice ? (
        <p
          id={noticeId}
          className='text-sm text-muted-foreground'
        >
          {notice}
        </p>
      ) : null}
    </>
  )
}
