'use client'

import { Label } from '@/components/ui/label'
import { RadioGroupItem } from '@/components/ui/radio-group'
import { useTranslations } from '@/lib/i18n/use-translations'

export function VisibilityOptions({ id }: { id: string }) {
  const t = useTranslations()
  const options = [
    { value: 'private', label: t('extracted.lists.listFormDialog.onlyYou_c080649d') },
    { value: 'unlisted', label: t('extracted.lists.listFormDialog.anyoneWithTheLink_5b7f7017') },
    { value: 'public', label: t('extracted.lists.listFormDialog.everyone_5594c7e8') },
  ] as const
  return options.map(option => (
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
  ))
}
