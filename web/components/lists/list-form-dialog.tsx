'use client'

import { EditRetry } from '@/lib/edit-retry'
import { changedFields } from '@/lib/changed-fields'
import { useGuardedDismissal } from '@vouchington/react-unsaved-changes'
import { useId, useRef, useState } from 'react'
import { reportMissingEntry } from '@/components/my/report-missing-entry'
import { CharacterLimitError } from '@/components/shared/character-limit-error'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Textarea } from '@/components/ui/textarea'
import { createList, updateList } from '@/lib/api/client/lists'
import { useTranslations } from '@/lib/i18n/use-translations'
import { announceListChange } from '@/lib/lists/list-changes'
import onError, { onSuccess } from '@/lib/on-error'
import type { List } from '@/types/api-responses'
import {
  codePointLength,
  LIST_DESCRIPTION_MAX_LENGTH,
  LIST_NAME_MAX_LENGTH,
} from '@ts-shared/utils/validation-core'

interface ListFormDialogProps {
  list?: Pick<List, 'id' | 'name' | 'description' | 'visibility'>
  onClose: () => void
  onSaved: (list: List) => void
}

export default function ListFormDialog({ list, onClose, onSaved }: ListFormDialogProps) {
  const t = useTranslations()
  const id = useId()
  // Compare against the same snapshot that initialized the fields, even if the page refreshes.
  const [draft, setDraft] = useState({ original: list, ...list })
  const { original, name = '' } = draft
  const description = draft.description ?? ''
  const [visibility, setVisibility] = useState<List['visibility']>(list?.visibility ?? 'private')
  const [saving, setSaving] = useState(false)
  const dismiss = useGuardedDismissal(open => {
    // A save in progress still finishes, so the form stays until its result is known.
    if (!open && !saving) onClose()
  })
  const retry = useRef(new EditRetry())
  const dirty = name !== (original?.name ?? '') || description !== (original?.description ?? '')
  const nameTooLong = codePointLength(name.trim()) > LIST_NAME_MAX_LENGTH
  const descriptionTooLong = codePointLength(description.trim()) > LIST_DESCRIPTION_MAX_LENGTH
  const options = [
    { value: 'private', label: t('extracted.lists.listFormDialog.onlyYou_c080649d') },
    { value: 'unlisted', label: t('extracted.lists.listFormDialog.anyoneWithTheLink_5b7f7017') },
    { value: 'public', label: t('extracted.lists.listFormDialog.everyone_5594c7e8') },
  ] as const

  async function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    const input = { name: name.trim(), description: description.trim() || null, visibility }
    const patch = original ? changedFields(original, input, retry.current.pending(original.id)) : {}
    try {
      const saved = original
        ? await retry.current.send(original.id, patch, () => updateList(original.id, patch))
        : await createList(input)
      announceListChange({ type: list ? 'updated' : 'created', list: saved.list })
      onSuccess(
        list
          ? t('extracted.lists.listFormDialog.listSaved_a65b8ae9')
          : t('extracted.lists.listFormDialog.listCreated_a0ab8685'),
      )
      onSaved(saved.list)
    } catch (err) {
      setSaving(false)
      if (original && reportMissingEntry(err, t)) return
      onError(err, {
        fallback: t('extracted.lists.listFormDialog.couldNotSave_74cca3cf'),
        tags: { form: 'list' },
      })
    }
  }

  return (
    <Dialog
      open
      onOpenChange={dismiss.handleOpenChange}
    >
      <DialogContent
        onFocusCapture={dismiss.handleFocusCapture}
        className='max-h-[90dvh] overflow-y-auto'
        data-pw='list-form-dialog'
      >
        <UnsavedChangesGuard
          dismissal={dismiss.guard}
          dirty={!saving && dirty}
        />
        <DialogHeader>
          <DialogTitle>
            {list
              ? t('extracted.lists.listFormDialog.editList_4ea320ac')
              : t('extracted.lists.listFormDialog.newList_a992f172')}
          </DialogTitle>
          <DialogDescription>
            {t('extracted.lists.listFormDialog.chooseANameAndWho_f8401404')}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className='space-y-4'
        >
          <div className='space-y-1'>
            <Label htmlFor={`${id}-name`}>
              {t('extracted.lists.listFormDialog.name_dcd1d522')}
            </Label>
            <Input
              id={`${id}-name`}
              readOnly={saving}
              value={name}
              onChange={event => setDraft({ ...draft, name: event.target.value })}
              required
              aria-invalid={nameTooLong}
              aria-describedby={`${id}-name-limit`}
              data-pw='list-form-name'
            />
            <CharacterLimitError
              id={`${id}-name-limit`}
              value={name.trim()}
              max={LIST_NAME_MAX_LENGTH}
            />
          </div>
          <div className='space-y-1'>
            <Label htmlFor={`${id}-description`}>
              {t('extracted.lists.listFormDialog.descriptionOptional_f6cbe2f0')}
            </Label>
            <Textarea
              id={`${id}-description`}
              disabled={saving}
              value={description}
              onChange={event => setDraft({ ...draft, description: event.target.value })}
              aria-invalid={descriptionTooLong}
              aria-describedby={`${id}-description-limit`}
              data-pw='list-form-description'
            />
            <CharacterLimitError
              id={`${id}-description-limit`}
              value={description.trim()}
              max={LIST_DESCRIPTION_MAX_LENGTH}
            />
          </div>
          <div className='space-y-2'>
            <Label id={`${id}-visibility`}>
              {t('extracted.lists.listFormDialog.whoCanSeeIt_5d34a0f3')}
            </Label>
            <RadioGroup
              disabled={saving}
              aria-labelledby={`${id}-visibility`}
              value={visibility}
              onValueChange={value => setVisibility(value as List['visibility'])}
            >
              {options.map(option => (
                <div
                  key={option.value}
                  className='flex items-center gap-2'
                >
                  <RadioGroupItem
                    id={`${id}-${option.value}`}
                    value={option.value}
                  />
                  <Label
                    htmlFor={`${id}-${option.value}`}
                    className='font-normal'
                  >
                    {option.label}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </div>
          <Button
            type='submit'
            className='w-full'
            loading={saving}
            disabled={saving || name.trim() === '' || nameTooLong || descriptionTooLong}
            data-pw='list-form-submit'
          >
            {list
              ? t('extracted.lists.listFormDialog.saveChanges_dd0ae7a5')
              : t('extracted.lists.listFormDialog.createList_4408d1a4')}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
