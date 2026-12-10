'use client'

import { useState } from 'react'
import { CURRENCIES, type CurrencyCode, type Money, type MoneyRange } from '@ts-shared/money'
import { Label } from '@/components/ui/label'
import { BankAccountMoneyInput } from './bank-account-money-input'

const selectClassName =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm'

type MoneyFieldProps = {
  id: string
  label: string
  kind: 'money' | 'money_range'
  value: unknown
  onChange: (value: unknown) => void
  translate: (key: string) => string
  defaultCurrency: CurrencyCode
  disabled?: boolean
}

export function ExperienceTemplateMoneyField({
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
