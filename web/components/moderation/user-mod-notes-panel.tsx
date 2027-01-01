'use client'

import type { Dismissal } from '@vouchington/react-unsaved-changes'
import { useReducer, useEffect, type SubmitEvent } from 'react'
import { useRemovalFocus } from '@vouchington/react-focus'
import { ApiError } from '@vouchington/api-client'
import { Button } from '@/components/ui/button'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Textarea } from '@/components/ui/textarea'
import { UserModNoteRow } from './user-mod-note-row'
import onError, { onSuccess } from '@/lib/on-error'
import {
  getUserModerationContext,
  createUserModNote,
  deleteUserModNote,
} from '@/lib/api/client/users'
import { panelReducer } from './user-mod-notes-helpers'
import { UserModContextSummary } from './user-mod-context-summary'
import { useTranslations } from '@/lib/i18n/use-translations'

interface UserModNotesPanelProps {
  dismissal?: React.RefObject<Dismissal | null>
  targetUserId: string
  communityId?: string | null
}

export function UserModNotesPanel({
  dismissal,
  targetUserId,
  communityId,
}: UserModNotesPanelProps) {
  const t = useTranslations()
  const [ps, dispatch] = useReducer(panelReducer, { status: 'loading' })
  const [body, setBody] = useReducer((_: string, v: string) => v, '')
  const [deletingId, setDeletingId] = useReducer((_: string | null, v: string | null) => v, null)
  const [submitting, setSubmitting] = useReducer((_: boolean, v: boolean) => v, false)
  const notesFocus = useRemovalFocus(deletingId)
  const communityIdForCreate = communityId ?? null

  useEffect(() => {
    let cancelled = false
    getUserModerationContext(targetUserId)
      .then(res => {
        if (!cancelled) dispatch({ type: 'loaded', context: res.context, notes: res.notes })
      })
      .catch(() => {
        if (!cancelled) dispatch({ type: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [targetUserId])

  async function handleDelete(noteId: string) {
    setDeletingId(noteId)
    try {
      await deleteUserModNote(targetUserId, noteId)
      dispatch({ type: 'remove', noteId })
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        dispatch({ type: 'remove', noteId })
        onSuccess(t('moderation.modNotes.alreadyDeleted'))
        return
      }
      onError(err, {
        fallback: t('extracted.moderation.userModNotesPanel.failedToDeleteNote_6dbf20cd'),
        tags: { form: 'mod-note-delete' },
      })
    } finally {
      setDeletingId(null)
    }
  }

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const trimmed = body.trim()
    if (!trimmed) return
    setSubmitting(true)
    try {
      const res = await createUserModNote(targetUserId, {
        body: trimmed,
        community_id: communityIdForCreate,
      })
      dispatch({ type: 'add', note: res.note })
      setBody('')
      onSuccess(t('extracted.moderation.userModNotesPanel.noteAdded_a7886ebc'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.moderation.userModNotesPanel.failedToAddNote_dfde4403'),
        tags: { form: 'mod-note-create' },
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      ref={notesFocus}
      data-pw='user-mod-notes-panel'
      className='space-y-4'
    >
      {ps.status === 'loading' && (
        <p className='text-sm text-muted-foreground'>
          {t('extracted.moderation.userModNotesPanel.loading_ba3bbbe1')}
        </p>
      )}
      {ps.status === 'error' && (
        <p
          role='alert'
          className='text-sm text-destructive'
        >
          {t('extracted.moderation.userModNotesPanel.failedToLoad_9cbf78a2')}
        </p>
      )}
      {ps.status === 'ready' && (
        <>
          <p
            data-focus-fallback
            tabIndex={-1}
            className='text-sm font-semibold'
          >
            {t('extracted.moderation.userModNotesPanel.moderatorNotes_2a4b5ed6')}
          </p>
          <UserModContextSummary context={ps.context} />
          <div className='space-y-2'>
            {ps.notes.length === 0 ? (
              <p className='text-xs text-muted-foreground'>
                {t('extracted.moderation.userModNotesPanel.noNotesYet_57bde4de')}
              </p>
            ) : (
              ps.notes.map(note => (
                <UserModNoteRow
                  key={note.id}
                  note={note}
                  deletingId={deletingId}
                  onDelete={handleDelete}
                />
              ))
            )}
          </div>
          <form
            onSubmit={handleSubmit}
            className='space-y-2'
          >
            <UnsavedChangesGuard
              dismissal={dismissal}
              dirty={!submitting && body !== ''}
            />
            <Textarea
              data-pw='mod-note-body'
              value={body}
              onChange={e => setBody(e.target.value)}
              placeholder={t('extracted.moderation.userModNotesPanel.addAModeratorNote_de756503')}
              rows={3}
              disabled={submitting}
            />
            <Button
              type='submit'
              size='sm'
              data-pw='mod-note-submit'
              disabled={submitting || !body.trim()}
              loading={submitting}
            >
              {t('extracted.moderation.userModNotesPanel.addNote_63565c04')}
            </Button>
          </form>
        </>
      )}
    </div>
  )
}
