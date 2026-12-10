'use client'

import type { Dispatch, SetStateAction } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import type { FinancialProfile } from '@/types/my'
import { CreditCardFields } from './credit-card-fields'
import { BankAccountFields } from './bank-account-fields'
import { ExperienceProfileFields } from './experience-profile-fields'
import { useTranslations } from '@/lib/i18n/use-translations'
import { CurrencySelect } from '@/components/shared/currency-select'
import type { CurrencyCode } from '@ts-shared/money'
import {
  changeStructuredDataCurrency,
  prepareDataForVertical,
  type StructuredDataState,
} from './experience-fields-state'
import type { ExperienceTemplateKey } from '@voucha/types/entities/experience'
import type { ExperienceFieldErrors } from './experience-validation'
export type { ExperienceTemplateKey } from '@voucha/types/entities/experience'
export type { StructuredDataState } from './experience-fields-state'

interface Props {
  vertical: ExperienceTemplateKey | null
  onVerticalChange: (v: ExperienceTemplateKey) => void
  structuredData: StructuredDataState
  onStructuredDataChange: Dispatch<SetStateAction<StructuredDataState>>
  userFinancialProfile?: FinancialProfile | null
  saveToProfile: boolean
  onSaveToProfileChange: (v: boolean) => void
  disabled?: boolean
  errors?: ExperienceFieldErrors
  onErrorsChange?: Dispatch<SetStateAction<ExperienceFieldErrors>>
}

export function ExperienceFields({
  vertical,
  onVerticalChange,
  structuredData,
  onStructuredDataChange,
  userFinancialProfile,
  saveToProfile,
  onSaveToProfileChange,
  disabled,
  errors,
  onErrorsChange,
}: Props) {
  const t = useTranslations()
  function update(key: string, value: unknown) {
    onStructuredDataChange(prev => ({ ...prev, [key]: value ?? null }))
    if (key in (errors ?? {})) {
      onErrorsChange?.(({ [key as keyof ExperienceFieldErrors]: _cleared, ...rest }) => rest)
    }
  }

  function handleVerticalChange(v: ExperienceTemplateKey) {
    onVerticalChange(v)
    onErrorsChange?.({})
    onStructuredDataChange(prepareDataForVertical(v, structuredData, userFinancialProfile))
  }

  return (
    <div className='space-y-4'>
      <p className='text-xs text-muted-foreground'>
        {t('extracted.posts.experienceFields.fieldsMarkedWithAreRequired_f14e37ab')}
      </p>
      <CurrencySelect
        id='experience-currency'
        value={(structuredData.currency as CurrencyCode | undefined) ?? 'usd'}
        onValueChange={currency => {
          onStructuredDataChange(previous => changeStructuredDataCurrency(previous, currency))
        }}
      />
      {/* Vertical selector */}
      <div className='space-y-1'>
        <Label
          htmlFor='dp-vertical'
          data-pw='experience-template-key-label'
        >
          {t('extracted.posts.experienceFields.category_1539ace7')}
        </Label>
        <Select
          disabled={disabled}
          value={vertical ?? ''}
          onValueChange={v => handleVerticalChange(v as ExperienceTemplateKey)}
        >
          <SelectTrigger
            id='dp-vertical'
            data-pw='experience-template-key-trigger'
          >
            <SelectValue
              placeholder={t('extracted.posts.experienceFields.selectCategory_e26788c5')}
            />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              value='credit_card'
              data-pw='experience-template-key-option-credit-card'
            >
              {t('extracted.posts.experienceFields.creditCard_9f629f57')}
            </SelectItem>
            <SelectItem
              value='bank_account'
              data-pw='experience-template-key-option-bank-account'
            >
              {t('extracted.posts.experienceFields.bankAccount_c6f645d8')}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Profile-specific fields — shown once a vertical is selected */}
      {vertical !== null && (
        <ExperienceProfileFields
          vertical={vertical}
          data={structuredData}
          onUpdate={update}
          userFinancialProfile={userFinancialProfile}
          saveToProfile={saveToProfile}
          onSaveToProfileChange={onSaveToProfileChange}
          disabled={disabled}
          errors={errors}
        />
      )}

      {/* Experience-specific fields */}
      {vertical === 'credit_card' && (
        <CreditCardFields
          data={structuredData}
          onUpdate={update}
          disabled={disabled}
          errors={errors}
        />
      )}

      {vertical === 'bank_account' && (
        <BankAccountFields
          data={structuredData}
          onUpdate={update}
          disabled={disabled}
          errors={errors}
        />
      )}
    </div>
  )
}
