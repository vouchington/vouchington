'use client'

import {
  EXPERIENCE_TEMPLATES,
  toBuiltInExperienceTemplateKey,
  type BuiltInExperienceTemplateKey,
} from '@ts-shared/experiences'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'

export function ExperienceReportFormatSelect({
  templateKey,
  showFreeFormNotice,
  hasPrimaryTopic = true,
  topicTemplateKey,
  retainedTemplateKey,
  disabled,
  changeReportFormat,
}: {
  templateKey: BuiltInExperienceTemplateKey | null
  showFreeFormNotice?: boolean
  hasPrimaryTopic?: boolean
  topicTemplateKey: BuiltInExperienceTemplateKey | null
  retainedTemplateKey: BuiltInExperienceTemplateKey | null
  disabled: boolean
  changeReportFormat: (key: BuiltInExperienceTemplateKey | null) => void
}) {
  const t = useTranslations()
  return (
    <>
      <output className='block text-sm text-muted-foreground empty:sr-only'>
        {showFreeFormNotice ? t('shared.experienceTemplate.form.freeFormOnly') : null}
      </output>
      {!hasPrimaryTopic && templateKey && (
        <p className='font-medium'>{t(EXPERIENCE_TEMPLATES[templateKey].labelKey)}</p>
      )}
      {hasPrimaryTopic && (topicTemplateKey || retainedTemplateKey) && (
        <div className='space-y-1'>
          <Label htmlFor='experience-report-format'>
            {t('shared.experienceTemplate.form.reportFormat')}
          </Label>
          <NativeSelect
            id='experience-report-format'
            data-pw='experience-report-format'
            value={templateKey ?? ''}
            disabled={disabled}
            onChange={event =>
              changeReportFormat(toBuiltInExperienceTemplateKey(event.target.value))
            }
          >
            {topicTemplateKey && (
              <option value={topicTemplateKey}>
                {t(EXPERIENCE_TEMPLATES[topicTemplateKey].labelKey)}
              </option>
            )}
            {retainedTemplateKey && (
              <option value={retainedTemplateKey}>
                {t(EXPERIENCE_TEMPLATES[retainedTemplateKey].labelKey)}
              </option>
            )}
            <option value=''>{t('shared.experienceTemplate.form.freeForm')}</option>
          </NativeSelect>
        </div>
      )}
    </>
  )
}
