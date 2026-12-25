'use client'

import { useId } from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/lib/i18n/use-translations'

export function BulkRemovalReason({
  commentsDropPrivateNote,
  publishedContentDropsReason,
  privateNoteMaxLength,
  reasonMaxLength,
  value,
  onChange,
}: {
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
  const showAuthorSeesReason =
    !privateNoteMaxLength && Boolean(reasonMaxLength) && !publishedContentDropsReason
  const notice = commentsDropPrivateNote
    ? t('extracted.moderation.staffPrivateNote.selectedCommentsWillNotKeepThis_d24918cf')
    : publishedContentDropsReason
      ? t('moderation.bulkActionToolbar.reasonNotSavedForPublished')
      : null
  const describedBy = [
    maxLength ? limitId : null,
    showAuthorSeesReason ? visibilityNoteId : null,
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
      {showAuthorSeesReason ? (
        <p
          id={visibilityNoteId}
          className='text-sm text-muted-foreground'
        >
          {t('moderation.rejectPost.authorSeesReason')}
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
