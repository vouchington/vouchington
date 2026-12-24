'use client'

import { useId } from 'react'
import { Ban, Check, ShieldAlert, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/lib/i18n/use-translations'

export type ModerationBulkAction = 'dismiss' | 'remove'

interface BulkActionToolbarProps {
  action: ModerationBulkAction | null
  canRemove?: boolean
  disabled?: boolean
  message?: string | null
  removeReason: string
  /** Set when the removal text is stored as a note the author does not see. */
  privateNoteMaxLength?: number
  /** Limit for removal text the author sees. */
  reasonMaxLength?: number
  /** Set when the selection holds comments, whose removal drops the private note. */
  commentsDropPrivateNote?: boolean
  /** Set when the selection holds published posts or comments, whose removal saves no reason. */
  publishedContentDropsReason?: boolean
  selectedCount: number
  showRemoveReason?: boolean
  onActionChange: (action: ModerationBulkAction | null) => void
  onClearSelection: () => void
  onConfirm: (action: ModerationBulkAction) => void
  onRemoveReasonChange?: (value: string) => void
}

export function BulkActionToolbar({
  action,
  canRemove = true,
  commentsDropPrivateNote = false,
  disabled = false,
  message,
  privateNoteMaxLength,
  publishedContentDropsReason = false,
  reasonMaxLength,
  removeReason,
  selectedCount,
  showRemoveReason = false,
  onActionChange,
  onClearSelection,
  onConfirm,
  onRemoveReasonChange,
}: BulkActionToolbarProps) {
  const t = useTranslations()
  const reasonId = useId()
  const limitId = useId()
  const noticeId = useId()
  if (selectedCount === 0) return null
  const maxLength = privateNoteMaxLength ?? reasonMaxLength
  const notice = commentsDropPrivateNote
    ? t('extracted.moderation.staffPrivateNote.selectedCommentsWillNotKeepThis_d24918cf')
    : publishedContentDropsReason
      ? t('moderation.bulkActionToolbar.reasonNotSavedForPublished')
      : null
  const describedBy = [maxLength ? limitId : null, notice ? noticeId : null]
    .filter(Boolean)
    .join(' ')

  return (
    <div className='rounded-md border bg-card p-3 shadow-sm'>
      <div className='flex flex-wrap items-center gap-2'>
        <p
          className='mr-auto text-sm font-medium'
          data-pw='moderation-selected-count'
        >
          {t('shared.counts.selected', { count: selectedCount })}
        </p>
        <Button
          size='sm'
          variant='outline'
          data-pw='bulk-dismiss-button'
          disabled={disabled}
          onClick={() => onActionChange('dismiss')}
        >
          <Check className='size-4' />
          {t('extracted.moderation.bulkActionToolbar.dismiss_48845bff')}
        </Button>
        <Button
          size='sm'
          variant='destructive'
          data-pw='bulk-remove-button'
          disabled={disabled || !canRemove}
          title={
            canRemove
              ? undefined
              : t(
                  'extracted.moderation.bulkActionToolbar.onlyAdministratorsCanBulkRemoveReported_56c7021e',
                )
          }
          onClick={() => onActionChange('remove')}
        >
          <Trash2 className='size-4' />
          {t('extracted.moderation.bulkActionToolbar.remove_c3812fc4')}
        </Button>
        <Button
          data-pw='bulk-action-toolbar-ban-user'
          size='sm'
          variant='outline'
          disabled
          title={t('extracted.moderation.bulkActionToolbar.bulkUserBansDependOnThe_4adf2910')}
        >
          <Ban className='size-4' />
          {t('extracted.moderation.bulkActionToolbar.banUser_29b589a6')}
        </Button>
        <Button
          data-pw='bulk-action-toolbar-escalate'
          size='sm'
          variant='outline'
          disabled
          title={t(
            'extracted.moderation.bulkActionToolbar.bulkEscalationDependsOnClaimAssign_8382896a',
          )}
        >
          <ShieldAlert className='size-4' />
          {t('extracted.moderation.bulkActionToolbar.escalate_d563aaf7')}
        </Button>
        <Button
          data-pw='bulk-action-toolbar-clear'
          size='sm'
          variant='ghost'
          disabled={disabled}
          onClick={onClearSelection}
        >
          <X className='size-4' />
          {t('extracted.moderation.bulkActionToolbar.clear_83b12c22')}
        </Button>
      </div>
      {message ? <p className='mt-2 text-sm text-muted-foreground'>{message}</p> : null}
      {action ? (
        <div className='mt-3 space-y-3 rounded-md border bg-muted/30 p-3'>
          <p className='text-sm'>
            {action === 'dismiss'
              ? t('shared.counts.confirmDismissal', { count: selectedCount })
              : t('shared.counts.confirmRemoval', { count: selectedCount })}
          </p>
          {action === 'remove' && showRemoveReason ? (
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
                value={removeReason}
                onChange={event => onRemoveReasonChange?.(event.target.value)}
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
              {notice ? (
                <p
                  id={noticeId}
                  className='text-sm text-muted-foreground'
                >
                  {notice}
                </p>
              ) : null}
            </>
          ) : null}
          <div className='flex flex-wrap gap-2'>
            <Button
              data-pw='bulk-action-toolbar-confirm'
              size='sm'
              variant={action === 'remove' ? 'destructive' : 'default'}
              disabled={disabled}
              onClick={() => onConfirm(action)}
            >
              {t('extracted.moderation.bulkActionToolbar.confirm_eebdd24a')}
            </Button>
            <Button
              data-pw='bulk-action-toolbar-cancel'
              size='sm'
              variant='outline'
              disabled={disabled}
              onClick={() => onActionChange(null)}
            >
              {t('extracted.moderation.bulkActionToolbar.cancel_19766ed6')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
