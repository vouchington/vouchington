'use client'

import { type CurrencyCode, type Money, type MoneyRange } from '@ts-shared/money'
import { BankAccountMoneyInput } from './bank-account-money-input'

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
  const currency = money?.currency ?? range?.minimum.currency ?? defaultCurrency
  return (
    <fieldset className='space-y-2'>
      <legend className='text-sm font-medium'>{label}</legend>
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
