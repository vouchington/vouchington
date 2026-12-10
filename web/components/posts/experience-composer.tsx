'use client'

import type { Dispatch, SetStateAction } from 'react'
import { EXPERIENCE_TEMPLATES, type BuiltInExperienceTemplateKey } from '@ts-shared/experiences'
import type { FinancialProfile } from '@/types/my'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Label } from '@/components/ui/label'
import { TopicAutocomplete } from './topic-autocomplete'
import { prepareDataForVertical, type StructuredDataState } from './experience-fields-state'
import {
  ExperienceTemplateFields,
  type ExperienceTemplateValues,
} from './experience-template-fields'
import {
  experienceFieldAria,
  experienceFieldErrorId,
  type ExperienceFieldErrors,
} from './experience-validation'

type Props = {
  templateKey: BuiltInExperienceTemplateKey | null
  onTemplateChange: (key: BuiltInExperienceTemplateKey | null) => void
  data: StructuredDataState
  onChange: Dispatch<SetStateAction<StructuredDataState>>
  profile?: FinancialProfile | null
  saveToProfile: boolean
  onSaveToProfileChange: (save: boolean) => void
  disabled: boolean
  errors: ExperienceFieldErrors
  clearErrors: () => void
}

export function ExperienceComposer({
  templateKey,
  onTemplateChange,
  data,
  onChange,
  profile,
  saveToProfile,
  onSaveToProfileChange,
  disabled,
  errors,
  clearErrors,
}: Props) {
  const t = useTranslations()
  const tags = (data.topic_ids ?? []) as string[]
  const topicNames = (data.topic_names ?? {}) as Record<string, string>
  const template = templateKey ? EXPERIENCE_TEMPLATES[templateKey] : null
  const value = toTemplateValues(templateKey, data)
  const keepsFinancialProfile = templateKey === 'credit_card' || templateKey === 'bank_account'
  return (
    <div className='space-y-4'>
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
          onChange={(id, name, topic) => {
            clearErrors()
            const key = topic?.experience_template_key
            const nextKey =
              key && Object.hasOwn(EXPERIENCE_TEMPLATES, key)
                ? (key as BuiltInExperienceTemplateKey)
                : null
            onTemplateChange(nextKey)
            const selected = {
              topic_name: name,
              topic_ids: id ? [id, ...tags.slice(1).filter(tag => tag !== id)] : [],
              topic_names: topicNames,
            }
            onChange(
              nextKey === 'credit_card' || nextKey === 'bank_account'
                ? prepareDataForVertical(nextKey, selected, profile)
                : selected,
            )
          }}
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
        <>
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
                  <button
                    className='underline'
                    type='button'
                    disabled={disabled}
                    onClick={() => onChange({ ...data, topic_ids: tags.filter(tag => tag !== id) })}
                  >
                    {t('shared.experienceTemplate.form.removeTopic')}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {template && <p className='font-medium'>{t(template.labelKey)}</p>}
          <ExperienceTemplateFields
            value={value}
            disabled={disabled}
            defaultCurrency={profile?.currency ?? 'usd'}
            outcomeTextMaxLength={140}
            translate={key => t(key)}
            errors={errors}
            onChange={next => {
              clearErrors()
              onChange({
                topic_name: data.topic_name,
                topic_ids: tags,
                topic_names: topicNames,
                currency: data.currency,
                ...next.details,
                ...next.typedFields,
                ...(next.templateKey
                  ? { attempt: next.attempt, result: next.outcome }
                  : { outcome_text: next.outcomeText }),
                application_date: next.occurredOn,
                occurred_precision: next.occurredPrecision,
              })
            }}
          />
          {keepsFinancialProfile && (
            <Label className='gap-2'>
              <input
                type='checkbox'
                checked={saveToProfile}
                disabled={disabled}
                onChange={event => onSaveToProfileChange(event.target.checked)}
              />
              {t('shared.experienceTemplate.form.saveProfile')}
            </Label>
          )}
        </>
      )}
    </div>
  )
}

function toTemplateValues(
  templateKey: BuiltInExperienceTemplateKey | null,
  data: StructuredDataState,
): ExperienceTemplateValues {
  const template = templateKey ? EXPERIENCE_TEMPLATES[templateKey] : undefined
  const values = (fields: readonly { id: string }[]) =>
    Object.fromEntries(
      fields.filter(field => data[field.id] != null).map(field => [field.id, data[field.id]]),
    )
  return {
    templateKey,
    attempt: typeof data.attempt === 'string' ? data.attempt : '',
    outcome: typeof data.result === 'string' ? data.result : '',
    outcomeText: typeof data.outcome_text === 'string' ? data.outcome_text : '',
    occurredOn: typeof data.application_date === 'string' ? data.application_date : '',
    occurredPrecision: data.occurred_precision === 'month' ? 'month' : 'day',
    details: values(template?.fields ?? []),
    typedFields: values(template?.typedFields ?? []),
  }
}
