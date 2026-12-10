'use client'

import { useState } from 'react'
import { CURRENCIES, type CurrencyCode, type Money, type MoneyRange } from '@ts-shared/money'
import type { ExperienceField } from '@ts-shared/experiences'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ExperienceFieldError } from './experience-field-error'
import { experienceFieldAria, type ExperienceFieldErrors } from './experience-validation'
import { BankAccountMoneyInput } from './bank-account-money-input'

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
      <MoneyField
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
    return (
      <div className='space-y-1'>
        <Label htmlFor={id}>{label}</Label>
        <select
          id={id}
          className={selectClassName}
          {...(field.id === 'credit_score_range' &&
            experienceFieldAria(errors, 'credit_score_range'))}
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

type MoneyFieldProps = Omit<FieldProps, 'field' | 'errors'> & {
  label: string
  kind: 'money' | 'money_range'
}

function MoneyField({
  id,
  label,
  kind,
  value,
  onChange,
  translate,
  defaultCurrency,
  disabled,
}: MoneyFieldProps) {
  const money = kind === 'money' ? (value as Money | undefined) : undefined
  const range = kind === 'money_range' ? (value as MoneyRange | undefined) : undefined
  const [emptyCurrency, setEmptyCurrency] = useState(defaultCurrency)
  const currency = money?.currency ?? range?.minimum.currency ?? emptyCurrency
  return (
    <fieldset className='space-y-2'>
      <legend className='text-sm font-medium'>{label}</legend>
      <div className='space-y-1'>
        <Label htmlFor={`${id}-currency`}>
          {translate('shared.experienceTemplate.form.currency')}
        </Label>
        <select
          id={`${id}-currency`}
          className={selectClassName}
          disabled={disabled || !!money || !!range}
          value={currency}
          aria-describedby={money || range ? `${id}-currency-help` : undefined}
          onChange={event => {
            setEmptyCurrency(event.target.value as CurrencyCode)
            onChange(undefined)
          }}
        >
          {CURRENCIES.map(item => (
            <option
              key={item.code}
              value={item.code}
            >
              {item.code.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
      {(money || range) && (
        <p
          id={`${id}-currency-help`}
          className='text-sm text-muted-foreground'
        >
          {translate('shared.experienceTemplate.form.clearAmountToChangeCurrency')}
        </p>
      )}
      {kind === 'money' ? (
        <BankAccountMoneyInput
          id={id}
          label={label}
          disabled={disabled}
          currency={currency}
          money={money}
          onChange={next => onChange(next ?? undefined)}
        />
      ) : (
        <div className='grid gap-3 sm:grid-cols-2'>
          <BankAccountMoneyInput
            id={`${id}-minimum`}
            label={translate('shared.experienceTemplate.form.minimum')}
            disabled={disabled}
            currency={currency}
            money={range?.minimum}
            onChange={minimum =>
              onChange(minimum ? { minimum, maximum: range?.maximum ?? null } : undefined)
            }
          />
          <BankAccountMoneyInput
            id={`${id}-maximum`}
            label={translate('shared.experienceTemplate.form.maximum')}
            disabled={disabled || !range}
            currency={currency}
            money={range?.maximum}
            onChange={maximum => {
              if (range) onChange({ ...range, maximum })
            }}
          />
        </div>
      )}
    </fieldset>
  )
}
