'use client'

import { Button } from '@/components/ui/button'
import { TimeAgo } from '@/components/shared/time-ago'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getUserLabel } from '@/lib/users/user-helpers'
import type { UserModNote } from '@/types/api-responses'

export function UserModNoteRow({
  note,
  deletingId,
  onDelete,
}: {
  note: UserModNote
  deletingId: string | null
  onDelete: (noteId: string) => void
}) {
  const t = useTranslations()
  // Return to the note itself so pressing Enter again cannot delete another note.
  return (
    <div
      data-pw='mod-note-item'
      data-focus-row={note.id}
      data-focus-return
      tabIndex={-1}
      className='space-y-1 rounded border p-2 text-xs'
    >
      <p className='whitespace-pre-wrap break-words'>{note.body}</p>
      <div className='flex items-center justify-between text-muted-foreground'>
        <span>
          {getUserLabel(
            {
              id: note.author_user_id,
              username: note.author_username,
              display_account: { name: note.author_display_name },
              is_deleted: note.author_is_deleted ?? undefined,
            },
            t,
          )}
        </span>
        <div className='flex items-center gap-2'>
          <span>
            {note.community_id
              ? (note.community_name ?? t('shared.moderation.deletedCommunity'))
              : t('extracted.moderation.userModNotesPanel.global_8001c274')}
          </span>
          <TimeAgo date={note.created_at} />
          <Button
            size='touchSm'
            variant='ghost'
            data-pw='mod-note-delete'
            aria-label={t('extracted.moderation.userModNotesPanel.deleteNote_b80e4f44')}
            loading={deletingId === note.id}
            disabled={deletingId !== null}
            onClick={() => onDelete(note.id)}
          >
            {t('extracted.moderation.userModNotesPanel.text_8db71ed2')}
          </Button>
        </div>
      </div>
    </div>
  )
}
