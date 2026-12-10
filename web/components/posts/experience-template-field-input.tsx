'use client'

import type { CurrencyCode } from '@ts-shared/money'
import type { ExperienceField } from '@ts-shared/experiences'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ExperienceFieldError } from './experience-field-error'
import { experienceFieldErrorId, type ExperienceFieldErrors } from './experience-validation'
import { ExperienceTemplateMoneyField } from './experience-template-money-field'

const selectClassName =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm'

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
        <select
          id={id}
          className={selectClassName}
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
        </select>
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
