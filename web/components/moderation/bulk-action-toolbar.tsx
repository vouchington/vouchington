'use client'

import { useId } from 'react'
import { Ban, Check, ShieldAlert, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  BulkRemovalReason,
  type BulkReasonAuthorVisibility,
} from '@/components/moderation/bulk-removal-reason'
import { useTranslations } from '@/lib/i18n/use-translations'
import { cn } from '@/lib/utils'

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
  /** Whether authors of all, only waiting, or none of the selected items will see the reason. */
  authorVisibility?: BulkReasonAuthorVisibility
  /** Set when the selection holds comments, whose removal drops the private note. */
  commentsDropPrivateNote?: boolean
  /** Set when the selection holds published posts or comments, whose removal saves no reason. */
  publishedContentDropsReason?: boolean
  /** Number of selected items eligible for bulk removal; defaults to selectedCount. */
  removableCount?: number
  selectedCount: number
  showRemoveReason?: boolean
  onActionChange: (action: ModerationBulkAction | null) => void
  onClearSelection: () => void
  onConfirm: (action: ModerationBulkAction) => void
  onRemoveReasonChange?: (value: string) => void
}

export function BulkActionToolbar({
  action,
  authorVisibility = 'none',
  canRemove = true,
  commentsDropPrivateNote = false,
  disabled = false,
  message,
  privateNoteMaxLength,
  publishedContentDropsReason = false,
  reasonMaxLength,
  removeReason,
  selectedCount,
  removableCount = selectedCount,
  showRemoveReason = false,
  onActionChange,
  onClearSelection,
  onConfirm,
  onRemoveReasonChange,
}: BulkActionToolbarProps) {
  const t = useTranslations()
  const removeDisabledReasonId = useId()
  const hasSelection = selectedCount > 0
  const showNoRemovableReason = hasSelection && canRemove && removableCount === 0
  const noRemovableReason = showNoRemovableReason
    ? t('moderation.bulkActionToolbar.noRemovableItemsSelected')
    : undefined
  const removeDisabledTitle = canRemove
    ? noRemovableReason
    : t('extracted.moderation.bulkActionToolbar.onlyAdministratorsCanBulkRemoveReported_56c7021e')

  return (
    // The status region stays mounted: an action that succeeds in full leaves nothing selected.
    <div
      className={
        hasSelection || message ? 'rounded-md border bg-card px-4 py-3 shadow-sm' : 'contents'
      }
    >
      {hasSelection ? (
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
            disabled={disabled || !canRemove || removableCount === 0}
            aria-describedby={showNoRemovableReason ? removeDisabledReasonId : undefined}
            title={removeDisabledTitle}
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
      ) : null}
      {noRemovableReason ? (
        <p
          id={removeDisabledReasonId}
          className='mt-2 text-sm text-muted-foreground'
        >
          {noRemovableReason}
        </p>
      ) : null}
      <output
        className={cn('block text-sm text-muted-foreground empty:sr-only', hasSelection && 'mt-2')}
      >
        {message}
      </output>
      {hasSelection && action && !(action === 'remove' && removableCount === 0) ? (
        <div className='mt-3 space-y-3 rounded-md border bg-muted/30 p-3'>
          <p className='text-sm'>
            {action === 'dismiss'
              ? t('shared.counts.confirmDismissal', { count: selectedCount })
              : t('shared.counts.confirmRemoval', { count: removableCount })}
          </p>
          {action === 'remove' && showRemoveReason ? (
            <BulkRemovalReason
              authorVisibility={authorVisibility}
              commentsDropPrivateNote={commentsDropPrivateNote}
              publishedContentDropsReason={publishedContentDropsReason}
              privateNoteMaxLength={privateNoteMaxLength}
              reasonMaxLength={reasonMaxLength}
              value={removeReason}
              onChange={onRemoveReasonChange}
            />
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
