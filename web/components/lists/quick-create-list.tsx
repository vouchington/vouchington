'use client'

import { useAddOnce } from '@/hooks/use-add-once'
import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CharacterLimitError } from '@/components/shared/character-limit-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createList } from '@/lib/api/client/lists'
import { useTranslations } from '@/lib/i18n/use-translations'
import { announceListChange } from '@/lib/lists/list-changes'
import onError, { onSuccess } from '@/lib/on-error'
import type { List } from '@/types/api-responses'
import { codePointLength, LIST_NAME_MAX_LENGTH } from '@ts-shared/utils/validation-core'

/** Creates a private list from the "Add to list" dialog, which then adds the open item to it. */
export function QuickCreateList({
  saving,
  onSavingChange,
  onCreated,
}: {
  /** Held by the dialog, which stays open while a list is being created. */
  saving: boolean
  onSavingChange: (saving: boolean) => void
  onCreated: (list: List) => void
}) {
  const t = useTranslations()
  const createListOnce = useAddOnce(createList)
  const router = useRouter()
  const id = useId()
  const [name, setName] = useState('')
  const nameTooLong = codePointLength(name.trim()) > LIST_NAME_MAX_LENGTH

  async function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || nameTooLong) return
    onSavingChange(true)
    try {
      const { list } = await createListOnce({ name: name.trim() })
      announceListChange({ type: 'created', list })
      onSuccess(t('extracted.lists.listFormDialog.listCreated_a0ab8685'))
      setName(current => (current === name ? '' : current))
      onCreated(list)
      // Back to a page that was open before must show the new list.
      router.refresh()
    } catch (err) {
      onError(err, {
        fallback: t('extracted.lists.listFormDialog.couldNotSave_74cca3cf'),
        tags: { form: 'list' },
      })
    } finally {
      onSavingChange(false)
    }
  }

  return (
    // ast-grep-ignore: web-form-locks-fields-while-saving -- a name typed while the list is created is kept for the next one
    <form
      onSubmit={handleSubmit}
      className='space-y-1 border-t pt-4'
    >
      <Label htmlFor={id}>{t('extracted.lists.quickCreateList.newListName_17c1a15e')}</Label>
      <div className='flex gap-2'>
        <Input
          id={id}
          value={name}
          onChange={event => setName(event.target.value)}
          required
          // At least one character that is not a space.
          pattern='.*\S.*'
          aria-invalid={nameTooLong}
          aria-describedby={`${id}-hint ${id}-limit`}
          data-pw='quick-create-list-name'
        />
        <Button
          type='submit'
          size='sm'
          loading={saving}
          // An empty name does not disable it: that would drop the focus after each new list.
          disabled={saving}
          data-pw='quick-create-list-submit'
        >
          {t('extracted.lists.quickCreateList.createAndAdd_1f0cce16')}
        </Button>
      </div>
      <CharacterLimitError
        id={`${id}-limit`}
        value={name.trim()}
        max={LIST_NAME_MAX_LENGTH}
      />
      <p
        id={`${id}-hint`}
        className='text-xs text-muted-foreground'
      >
        {t('extracted.lists.quickCreateList.onlyYouCanSee_e1e092a0')}
      </p>
    </form>
  )
}
