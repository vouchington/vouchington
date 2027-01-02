'use client'

import { useOptionalAuth } from '@/lib/auth/context'
import { ReportMenuKebab } from '@/components/shared/report-menu-item'

export function PublicVouchNote({
  authorId,
  note,
}: {
  authorId: string
  note: { id: string; text: string }
}) {
  const viewer = useOptionalAuth()?.currentUser
  return (
    <span className='flex min-w-0 items-start gap-1'>
      <span className='min-w-0 whitespace-pre-wrap wrap-anywhere text-sm text-foreground'>
        {note.text}
      </span>
      {viewer && viewer.id !== authorId && (
        <ReportMenuKebab
          entityType='user'
          entityId={authorId}
          reportedNote={{ vouchNoteId: note.id, text: note.text }}
          data-pw='report-vouch-note'
          className='-my-3'
        />
      )}
    </span>
  )
}
