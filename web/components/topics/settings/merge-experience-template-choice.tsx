'use client'

import {
  EXPERIENCE_TEMPLATE_LABELS,
  toBuiltInExperienceTemplateKey,
} from '@ts-shared/experiences/template-labels'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { useTranslations } from '@/lib/i18n/use-translations'

export function MergeExperienceTemplateChoice({
  source,
  destination,
  value,
  onChange,
  disabled,
}: {
  source: string | null
  destination: string | null
  value: string
  onChange: (value: string) => void
  disabled: boolean
}) {
  const t = useTranslations()
  const templateLabel = (template: string | null) => {
    const key = toBuiltInExperienceTemplateKey(template)
    return key ? t(EXPERIENCE_TEMPLATE_LABELS[key]) : t('settings.topics.merge.noTemplate')
  }

  return (
    <div className='space-y-2'>
      <Label htmlFor='merge-topic-experience-template'>
        {t('settings.topics.merge.experienceTemplate')}
      </Label>
      <NativeSelect
        id='merge-topic-experience-template'
        data-pw='merge-topic-experience-template'
        value={value}
        disabled={disabled}
        onChange={event => onChange(event.target.value)}
        required
      >
        <option value=''>{t('settings.topics.merge.selectTemplate')}</option>
        <option value='source'>{templateLabel(source)}</option>
        <option value='destination'>{templateLabel(destination)}</option>
      </NativeSelect>
    </div>
  )
}
