'use client'

import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CommentAnonymousOption({
  id,
  checked,
  onChange,
}: {
  id: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const t = useTranslations()
  return (
    <div className='flex items-center gap-2 text-sm'>
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value: boolean | 'indeterminate') => onChange(value === true)}
      />
      <Label
        htmlFor={id}
        className='text-sm font-normal'
      >
        {t('extracted.comments.commentReplyForm.replyAnonymously_cddd88bd')}
      </Label>
    </div>
  )
}
