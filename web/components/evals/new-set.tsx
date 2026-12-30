import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { evals } from '@/lib/api/client/evals'
import { getFormText } from '@/lib/form-data'
import { EVAL_SET_TYPES } from '@/lib/i18n/code-labels/eval-set'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Model } from './use-eval-workspace'

export function NewSet({ model }: { model: Model }) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const { communityId, perform, reload } = model
  // An arrow, not a function declaration: React Compiler built the declaration into a
  // binding it never assigned, so the production button threw "create is not a function".
  const create = (input: Parameters<typeof evals.create>[0]) =>
    perform(async () => {
      const created = await evals.create(input)
      setOpen(false)
      await reload(created.id)
    }, t('evals.setCreated'))
  // A community has one kind of set, so there is nothing to choose.
  if (communityId) {
    return (
      <Button
        type='button'
        onClick={() => create({ classifier: 'community-moderation', communityId })}
      >
        {t('evals.createSet')}
      </Button>
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      <DialogTrigger asChild>
        <Button type='button'>{t('evals.newSet')}</Button>
      </DialogTrigger>
      <DialogContent className='max-h-[90dvh] overflow-y-auto'>
        <DialogTitle>{t('evals.newSet')}</DialogTitle>
        <DialogDescription>{t('evals.newSetHelp')}</DialogDescription>
        {/* The dialog is outside the page's disabled fieldset. */}
        <fieldset
          disabled={model.pending}
          className='min-w-0'
        >
          <form
            className='grid gap-4'
            // Not `action=`: React resets an action form even when the create fails.
            onSubmit={event => {
              event.preventDefault()
              const chosen = getFormText(new FormData(event.currentTarget), 'type')
              const type = EVAL_SET_TYPES.find(item => item.id === chosen)
              if (type) create(type.create)
            }}
          >
            <fieldset
              aria-label={t('evals.setType')}
              className='grid gap-2'
            >
              {EVAL_SET_TYPES.map(type => (
                <Label
                  key={type.id}
                  className='flex cursor-pointer items-start gap-3 rounded-md border p-3 has-checked:border-primary has-checked:bg-muted'
                >
                  <Input
                    type='radio'
                    name='type'
                    // ast-grep-ignore: web-no-id-text-input -- a radio over the fixed set types; nobody types the ID
                    value={type.id}
                    required
                    className='size-4 shrink-0 shadow-none'
                  />
                  <span className='grid gap-1'>
                    <span className='font-medium'>{t(type.name)}</span>
                    <span className='font-normal leading-snug text-muted-foreground'>
                      {t(type.description)}
                    </span>
                  </span>
                </Label>
              ))}
            </fieldset>
            <Button type='submit'>{t('evals.createSet')}</Button>
          </form>
        </fieldset>
      </DialogContent>
    </Dialog>
  )
}
