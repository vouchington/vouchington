'use client'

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
  if (draft === null)
    return (
      <>
        {note && <p className='whitespace-pre-wrap wrap-anywhere'>{note}</p>}
        <Button
          variant='outline'
          disabled={disabled}
          onClick={() => setDraft(note ?? '')}
        >
          {note ? t('shared.webSearch.vouch.noteEdit') : t('shared.webSearch.vouch.noteAdd')}
        </Button>
      </>
    )
  return (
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
          setError(t(vouchNoteError(err) ?? 'shared.webSearch.vouch.failed'))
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
        <Label>
          {t('shared.webSearch.vouch.note')}
          <Textarea
            className='w-full rounded-md border p-2'
            value={draft}
            onChange={event => setDraft(event.target.value)}
          />
        </Label>
        {error && <p role='alert'>{error}</p>}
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
      </fieldset>
    </form>
  )
}
