'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Topic } from '@/types/topics'

export function BasicInfoSection({
  basicSaving,
  onBasicSubmit,
  topic,
}: {
  basicSaving: boolean
  onBasicSubmit: (e: React.SubmitEvent<HTMLFormElement>, onSaved: () => void) => void
  topic: Topic
}) {
  const t = useTranslations()
  const mounted = useDidHydrate()
  const [typedName, setTypedName] = useState<string | null>(null)
  const [typedMarkdown, setTypedMarkdown] = useState<string | null>(null)
  const name = typedName ?? topic.name
  const markdown = typedMarkdown ?? topic.markdown ?? ''
  function onSaved() {
    setTypedName(current => (current === typedName ? null : current))
    setTypedMarkdown(current => (current === typedMarkdown ? null : current))
  }
  const savedMarkdown = topic.markdown ?? ''
  const dirty = name !== topic.name || markdown !== savedMarkdown

  return (
    <section className='bg-card p-6 shadow-sm dark:shadow-none sm:rounded-lg'>
      <h2
        data-pw='basic-info-heading'
        className='mb-4 text-xl font-semibold text-foreground'
      >
        {t('extracted.settings.basicInfoSection.basicInfo_c6b65932')}
      </h2>
      <form
        onSubmit={event => onBasicSubmit(event, onSaved)}
        className='space-y-4'
      >
        <fieldset
          disabled={basicSaving}
          className='min-w-0 space-y-4'
        >
          <div>
            <Label htmlFor='name'>{t('extracted.settings.basicInfoSection.name_dcd1d522')}</Label>
            <Input
              type='text'
              id='name'
              name='name'
              data-pw='topic-edit-name-input'
              value={name}
              onChange={event => setTypedName(event.target.value)}
              required
              placeholder={t('extracted.settings.basicInfoSection.topicName_c05cbe5c')}
              className='mt-1'
              dir='auto'
            />
          </div>
          <div>
            <Label htmlFor='markdown'>
              {t('extracted.settings.basicInfoSection.markdown_0e52f6b9')}
            </Label>
            <Textarea
              id='markdown'
              name='markdown'
              data-pw='topic-edit-markdown-input'
              rows={6}
              value={markdown}
              onChange={event => setTypedMarkdown(event.target.value)}
              placeholder={t(
                'extracted.settings.basicInfoSection.writeMarkdownForThisTopic_03faf439',
              )}
              className='mt-1 font-mono'
              dir='auto'
            />
          </div>
        </fieldset>
        <UnsavedChangesGuard dirty={dirty} />
        <Button
          type='submit'
          data-pw='save-basic-info'
          loading={basicSaving}
          disabled={!mounted || basicSaving}
        >
          {basicSaving
            ? t('extracted.settings.basicInfoSection.saving_dc85af8f')
            : t('extracted.settings.basicInfoSection.saveBasicInfo_4d732e7d')}
        </Button>
      </form>
    </section>
  )
}
