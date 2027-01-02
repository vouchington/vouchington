'use client'
import { useRowFocus } from '@vouchington/react-focus'
import onError from '@/lib/on-error'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { editVouchNote } from '@/lib/api/client/url-vouches'
import { useTranslations } from '@/lib/i18n/use-translations'
import { vouchNoteError } from './vouch-note-error'

export function VouchNoteEditor({
  id,
  note,
  disabled,
  onSave,
}: {
  id: string
  note: string | null
  disabled: boolean
  onSave: (note: string | null) => void
}) {
  const t = useTranslations()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const emailRecovery = useEmailVerificationRecovery()
  const focus = useRowFocus({ editingId: draft === null ? null : id, confirmingId: null })
  return (
    <div ref={focus}>
      <div data-focus-row={id}>
        {draft === null ? (
          <>
            {note && <p className='mb-1 text-sm whitespace-pre-wrap wrap-anywhere'>{note}</p>}
            <Button
              variant='outline'
              data-focus-return
              disabled={disabled}
              onClick={() => setDraft(note ?? '')}
            >
              {note ? t('shared.webSearch.vouch.noteEdit') : t('shared.webSearch.vouch.noteAdd')}
            </Button>
          </>
        ) : (
          <form
            onSubmit={async event => {
              event.preventDefault()
              if (disabled || saving) return
              const value = draft.trim() || null
              setSaving(true)
              setError('')
              try {
                await editVouchNote(id, value)
                onSave(value)
                setDraft(null)
              } catch (err) {
                // Clearing a note runs no safety check, so its failures say nothing about one.
                const problem = value && vouchNoteError(err)
                if (problem) setError(t(problem))
                else if (isEmailVerificationRequired(err) && emailRecovery)
                  emailRecovery.openEmailVerificationRecovery()
                else
                  setError(
                    onError(err, {
                      display: 'inline',
                      fallback: t('shared.webSearch.vouch.failed'),
                    }),
                  )
              } finally {
                setSaving(false)
              }
            }}
          >
            <UnsavedChangesGuard dirty={draft !== (note ?? '') && !saving} />
            <fieldset
              disabled={disabled || saving}
              className='min-w-0 space-y-2'
            >
              <Label className='block'>
                {t('shared.webSearch.vouch.note')}
                <Textarea
                  className='mt-2'
                  value={draft}
                  onChange={event => setDraft(event.target.value)}
                />
              </Label>
              {error && (
                <p
                  role='alert'
                  className='text-sm text-destructive'
                >
                  {error}
                </p>
              )}
              <div className='flex flex-wrap gap-2'>
                <Button
                  type='submit'
                  loading={saving}
                >
                  {t('common.save')}
                </Button>
                <Button
                  type='button'
                  variant='outline'
                  onClick={() => {
                    setDraft(null)
                    setError('')
                  }}
                >
                  {t('common.cancel')}
                </Button>
              </div>
            </fieldset>
          </form>
        )}
      </div>
    </div>
  )
}
