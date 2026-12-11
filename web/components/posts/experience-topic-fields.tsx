'use client'

import type { Topic } from '@/types/topics'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { TopicAutocomplete } from './topic-autocomplete'
import type { StructuredDataState } from './experience-fields-state'
import {
  experienceFieldAria,
  experienceFieldErrorId,
  type ExperienceFieldErrors,
} from './experience-validation'

export function ExperienceTopicFields({
  data,
  onChange,
  onPrimaryChange,
  disabled,
  errors,
}: {
  data: StructuredDataState
  onChange: (data: StructuredDataState) => void
  onPrimaryChange: (id: string, name: string, topic?: Topic) => void
  disabled: boolean
  errors: ExperienceFieldErrors
}) {
  const t = useTranslations()
  const tags = (data.topic_ids ?? []) as string[]
  const topicNames = (data.topic_names ?? {}) as Record<string, string>
  return (
    <>
      <div className='space-y-1'>
        <Label htmlFor='experience-primary-topic'>
          {t('shared.experienceTemplate.form.primaryTopic')}
        </Label>
        <TopicAutocomplete
          id='experience-primary-topic'
          ariaLabel={t('shared.experienceTemplate.form.primaryTopic')}
          label={typeof data.topic_name === 'string' ? data.topic_name : ''}
          value={tags[0] ?? null}
          clearOnTextEdit
          disabled={disabled}
          inputAria={experienceFieldAria(errors, 'topic_ids')}
          onChange={onPrimaryChange}
        />
        {errors.topic_ids && (
          <p
            id={experienceFieldErrorId('topic_ids')}
            role='alert'
            className='text-sm text-destructive'
          >
            {t(
              errors.topic_ids === 'required'
                ? 'shared.experienceTemplate.form.topicRequired'
                : 'shared.experienceForm.fieldInvalid',
            )}
          </p>
        )}
      </div>
      {tags.length > 0 && (
        <div className='space-y-1'>
          <Label htmlFor='experience-additional-topics'>
            {t('shared.experienceTemplate.form.additionalTopics')}
          </Label>
          <TopicAutocomplete
            id='experience-additional-topics'
            ariaLabel={t('shared.experienceTemplate.form.additionalTopics')}
            label=''
            value={null}
            disabled={disabled}
            excludeIds={tags}
            onChange={(id, name) =>
              onChange({
                ...data,
                topic_ids: [...tags, id],
                topic_names: { ...topicNames, [id]: name },
              })
            }
          />
          <ul className='space-y-1'>
            {tags.slice(1).map(id => (
              <li
                key={id}
                className='flex items-center justify-between gap-2'
              >
                <span>{topicNames[id] ?? id}</span>
                <Button
                  variant='link'
                  type='button'
                  disabled={disabled}
                  onClick={() => onChange({ ...data, topic_ids: tags.filter(tag => tag !== id) })}
                >
                  {t('shared.experienceTemplate.form.removeTopic')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
