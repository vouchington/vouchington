'use client'

import { keepOpenForToasts } from '@/components/dialog-primitives'
import { useGuardedDismissal } from '@vouchington/react-unsaved-changes'
import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { UserModNotesPanel } from './user-mod-notes-panel'
import { useTranslations } from '@/lib/i18n/use-translations'

export function UserModNotesControl({
  targetUserId,
  communityId,
}: {
  targetUserId: string | null
  communityId?: string | null
}) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const dismiss = useGuardedDismissal(setOpen)
  if (targetUserId === null) return null

  return (
    <Popover
      open={open}
      onOpenChange={dismiss.handleOpenChange}
    >
      <PopoverTrigger
        data-pw='user-mod-notes-trigger'
        className='cursor-pointer rounded text-xs underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        aria-label={t('extracted.moderation.userModNotesCell.viewModeratorNotes_c7c79aa4')}
      >
        {t('extracted.moderation.userModNotesCell.notes_8a7525b1')}
      </PopoverTrigger>
      <PopoverContent
        onInteractOutside={keepOpenForToasts(dismiss.handleInteractOutside)}
        onFocusCapture={dismiss.handleFocusCapture}
        aria-label={t('extracted.moderation.userModNotesPanel.moderatorNotes_2a4b5ed6')}
        className='max-h-[min(80vh,32rem,var(--radix-popover-content-available-height))] w-96 overflow-y-auto'
      >
        <UserModNotesPanel
          dismissal={dismiss.guard}
          targetUserId={targetUserId}
          communityId={communityId}
        />
      </PopoverContent>
    </Popover>
  )
}

export function UserModNotesCell({
  targetUserId,
  communityId,
}: {
  targetUserId: string | null
  communityId?: string | null
}) {
  const t = useTranslations()
  if (targetUserId === null) {
    return (
      <td className='px-6 py-4 text-sm'>
        <span className='text-xs text-muted-foreground'>
          {t('extracted.moderation.userModNotesCell.text_bda05058')}
        </span>
      </td>
    )
  }
  return (
    <td className='px-6 py-4 text-sm'>
      <UserModNotesControl
        targetUserId={targetUserId}
        communityId={communityId}
      />
    </td>
  )
}
