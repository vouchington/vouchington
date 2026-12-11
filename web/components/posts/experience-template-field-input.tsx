'use client'

import type { ExperienceTemplateValues } from './experience-fields-state'

import type { CurrencyCode } from '@ts-shared/money'
import type { ExperienceField } from '@ts-shared/experiences'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { ExperienceFieldError } from './experience-field-error'
import { experienceFieldErrorId, type ExperienceFieldErrors } from './experience-validation'
import { ExperienceTemplateMoneyField } from './experience-template-money-field'

type FieldProps = {
  id: string
  field: ExperienceField
  errors: ExperienceFieldErrors
  value: unknown
  onChange: (value: unknown) => void
  translate: (key: string) => string
  defaultCurrency: CurrencyCode
  disabled?: boolean
}

export function ExperienceTemplateFieldInput({
  id,
  field,
  errors,
  value,
  onChange,
  translate,
  defaultCurrency,
  disabled,
}: FieldProps) {
  const label = translate(field.labelKey)
  if (field.kind === 'money' || field.kind === 'money_range') {
    return (
      <ExperienceTemplateMoneyField
        id={id}
        label={label}
        kind={field.kind}
        value={value}
        onChange={onChange}
        translate={translate}
        defaultCurrency={defaultCurrency}
        disabled={disabled}
      />
    )
  }
  if (field.kind === 'choice' || field.kind === 'boolean') {
    const hasError = field.id === 'credit_score_range' && !!errors.credit_score_range
    return (
      <div className='space-y-1'>
        <Label htmlFor={id}>{label}</Label>
        <NativeSelect
          id={id}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? experienceFieldErrorId('credit_score_range') : undefined}
          disabled={disabled}
          value={typeof value === 'boolean' || typeof value === 'string' ? String(value) : ''}
          onChange={event =>
            onChange(
              event.target.value === ''
                ? undefined
                : field.kind === 'boolean'
                  ? event.target.value === 'true'
                  : event.target.value,
            )
          }
        >
          <option value=''>{translate('shared.experienceTemplate.form.notSpecified')}</option>
          {field.kind === 'choice' ? (
            field.options.map(option => (
              <option
                key={option.value}
                value={option.value}
              >
                {translate(option.labelKey)}
              </option>
            ))
          ) : (
            <>
              <option value='true'>{translate('shared.experienceTemplate.form.yes')}</option>
              <option value='false'>{translate('shared.experienceTemplate.form.no')}</option>
            </>
          )}
        </NativeSelect>
        {field.id === 'credit_score_range' && (
          <ExperienceFieldError
            errors={errors}
            field='credit_score_range'
          />
        )}
      </div>
    )
  }
  return (
    <div className='space-y-1'>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        disabled={disabled}
        type={field.kind === 'integer' ? 'number' : field.kind === 'date' ? 'date' : 'text'}
        min={field.kind === 'integer' ? field.minimum : undefined}
        max={field.kind === 'integer' ? field.maximum : undefined}
        step={field.kind === 'integer' ? 1 : undefined}
        maxLength={field.kind === 'short_text' ? field.maxLength : undefined}
        value={typeof value === 'string' || typeof value === 'number' ? value : ''}
        onChange={event =>
          onChange(
            event.target.value === ''
              ? undefined
              : field.kind === 'integer'
                ? event.target.valueAsNumber
                : event.target.value,
          )
        }
      />
    </div>
  )
}

export function ExperienceDateFields({
  id,
  value,
  onChange,
  translate,
  disabled,
}: {
  id: string
  value: ExperienceTemplateValues
  onChange: (value: ExperienceTemplateValues) => void
  translate: (key: string) => string
  disabled?: boolean
}) {
  return (
    <>
      <div className='space-y-1'>
        <Label htmlFor={`${id}-precision`}>
          {translate('shared.experienceTemplate.form.datePrecision')}
        </Label>
        <NativeSelect
          id={`${id}-precision`}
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
        </NativeSelect>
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
    </>
  )
}
