'use client'

import { useId } from 'react'
import type { CurrencyCode } from '@ts-shared/money'
import { EXPERIENCE_TEMPLATES, type BuiltInExperienceTemplateKey } from '@ts-shared/experiences'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ExperienceFieldError } from './experience-field-error'
import { experienceFieldErrorId, type ExperienceFieldErrors } from './experience-validation'
import { ExperienceTemplateFieldInput } from './experience-template-field-input'

export type ExperienceTemplateValues = {
  templateKey: BuiltInExperienceTemplateKey | null
  attempt: string
  outcome: string
  outcomeText: string
  occurredOn: string
  occurredPrecision: 'day' | 'month'
  details: Record<string, unknown>
  typedFields: Record<string, unknown>
}

type Props = {
  value: ExperienceTemplateValues
  errors: ExperienceFieldErrors
  onChange: (value: ExperienceTemplateValues) => void
  /** Resolves template and form label keys through the application's message catalog. */
  translate: (key: string) => string
  defaultCurrency: CurrencyCode
  outcomeTextMaxLength?: number
  disabled?: boolean
}

const selectClassName =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm'

export function ExperienceTemplateFields({
  value,
  errors,
  onChange,
  translate,
  defaultCurrency,
  outcomeTextMaxLength,
  disabled,
}: Props) {
  const id = useId()
  const template = value.templateKey === null ? null : EXPERIENCE_TEMPLATES[value.templateKey]
  const attempt = template?.attempts.find(item => item.id === value.attempt)

  function updateField(group: 'details' | 'typedFields', fieldId: string, fieldValue: unknown) {
    const { [fieldId]: _previous, ...remaining } = value[group]
    onChange({
      ...value,
      [group]: fieldValue === undefined ? remaining : { ...remaining, [fieldId]: fieldValue },
    })
  }

  return (
    <div className='space-y-4'>
      {template ? (
        <>
          <div className='space-y-1'>
            <Label htmlFor={`${id}-attempt`}>
              {translate('shared.experienceTemplate.form.attempt')}
            </Label>
            <select
              id={`${id}-attempt`}
              className={selectClassName}
              required
              disabled={disabled}
              value={value.attempt}
              onChange={event => onChange({ ...value, attempt: event.target.value, outcome: '' })}
            >
              <option value=''>{translate('shared.experienceTemplate.form.selectAttempt')}</option>
              {template.attempts.map(item => (
                <option
                  key={item.id}
                  value={item.id}
                >
                  {translate(item.labelKey)}
                </option>
              ))}
            </select>
          </div>
          <div className='space-y-1'>
            <Label htmlFor={`${id}-outcome`}>
              {translate('shared.experienceTemplate.form.outcome')}
            </Label>
            <select
              id={`${id}-outcome`}
              className={selectClassName}
              required
              aria-invalid={errors.result ? true : undefined}
              aria-describedby={errors.result ? experienceFieldErrorId('result') : undefined}
              disabled={disabled || !attempt}
              value={value.outcome}
              onChange={event => onChange({ ...value, outcome: event.target.value })}
            >
              <option value=''>{translate('shared.experienceTemplate.form.selectOutcome')}</option>
              {attempt?.outcomes.map(item => (
                <option
                  key={item.id}
                  value={item.id}
                >
                  {translate(item.labelKey)}
                </option>
              ))}
            </select>
            <ExperienceFieldError
              errors={errors}
              field='result'
            />
          </div>
        </>
      ) : (
        <div className='space-y-1'>
          <Label htmlFor={`${id}-outcome-text`}>
            {translate('shared.experienceTemplate.form.outcomeText')}
          </Label>
          <Input
            id={`${id}-outcome-text`}
            required
            maxLength={outcomeTextMaxLength}
            disabled={disabled}
            value={value.outcomeText}
            onChange={event => onChange({ ...value, outcomeText: event.target.value })}
          />
        </div>
      )}
      <div className='space-y-1'>
        <Label htmlFor={`${id}-precision`}>
          {translate('shared.experienceTemplate.form.datePrecision')}
        </Label>
        <select
          id={`${id}-precision`}
          className={selectClassName}
          disabled={disabled}
          value={value.occurredPrecision}
          onChange={event =>
            onChange({
              ...value,
              occurredPrecision: event.target.value as 'day' | 'month',
              occurredOn: '',
            })
          }
        >
          <option value='day'>{translate('shared.experienceTemplate.form.day')}</option>
          <option value='month'>{translate('shared.experienceTemplate.form.month')}</option>
        </select>
      </div>
      <div className='space-y-1'>
        <Label htmlFor={`${id}-occurred-on`}>
          {translate('shared.experienceTemplate.form.date')}
        </Label>
        <Input
          id={`${id}-occurred-on`}
          type={value.occurredPrecision === 'month' ? 'month' : 'date'}
          required
          disabled={disabled}
          value={
            value.occurredPrecision === 'month' ? value.occurredOn.slice(0, 7) : value.occurredOn
          }
          onChange={event =>
            onChange({
              ...value,
              occurredOn:
                value.occurredPrecision === 'month' && event.target.value
                  ? `${event.target.value}-01`
                  : event.target.value,
            })
          }
        />
      </div>
      {template &&
        [
          ...template.fields.map(field => ({ field, group: 'details' as const })),
          ...template.typedFields.map(field => ({ field, group: 'typedFields' as const })),
        ].map(({ field, group }) => (
          <ExperienceTemplateFieldInput
            key={`${group}-${field.id}`}
            id={`${id}-${group}-${field.id}`}
            field={field}
            value={value[group][field.id]}
            onChange={next => updateField(group, field.id, next)}
            translate={translate}
            defaultCurrency={defaultCurrency}
            disabled={disabled}
            errors={errors}
          />
        ))}
    </div>
  )
}
