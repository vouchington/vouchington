import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { CurrencyCode } from '@ts-shared/money'
import { useTranslations } from '@/lib/i18n/use-translations'
import { toTemplateValues, type ExperienceTemplateValues } from '../experience-fields-state'
import { ExperienceTemplateFields } from '../experience-template-fields'

function renderFields(templateKey: ExperienceTemplateValues['templateKey']) {
  const onChange = vi.fn<(value: ExperienceTemplateValues) => void>()
  const onCurrencyChange = vi.fn<(currency: CurrencyCode) => void>()

  function Form() {
    const t = useTranslations()
    const [value, setValue] = useState(() => toTemplateValues(templateKey, {}))
    return (
      <ExperienceTemplateFields
        value={value}
        errors={{}}
        translate={t}
        defaultCurrency='usd'
        onCurrencyChange={templateKey ? onCurrencyChange : undefined}
        onChange={next => {
          setValue(next)
          onChange(next)
        }}
      />
    )
  }

  render(<Form />)
  return { onChange, onCurrencyChange }
}

describe('experience template fields', () => {
  it('keeps display fields and typed values separate, including clearing optional inputs', () => {
    const { onChange, onCurrencyChange } = renderFields('bank_account')
    const incomeMinimum = screen.getByRole('textbox', { name: 'Minimum' })
    const incomeMaximum = screen.getByRole('textbox', { name: 'Maximum' })
    const bonusAmount = screen.getByRole('textbox', { name: 'Bonus amount' })
    const existingRelationship = screen.getByLabelText('Existing relationship')

    expect(incomeMaximum).toBeDisabled()
    fireEvent.change(incomeMinimum, { target: { value: '45000' } })
    fireEvent.change(incomeMaximum, { target: { value: '65000' } })
    fireEvent.change(bonusAmount, { target: { value: '123' } })
    fireEvent.change(existingRelationship, { target: { value: 'false' } })
    fireEvent.change(screen.getByLabelText('Bonus requirements'), {
      target: { value: 'Three monthly deposits' },
    })
    fireEvent.change(screen.getByLabelText('Credit score range'), { target: { value: '740-799' } })

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        details: {
          stated_income_range: {
            minimum: { amount: 4_500_000, currency: 'usd' },
            maximum: { amount: 6_500_000, currency: 'usd' },
          },
          bonus_amount: { amount: 12_300, currency: 'usd' },
          existing_relationship: false,
        },
        typedFields: {
          credit_score_range: '740-799',
          bonus_requirements: 'Three monthly deposits',
        },
      }),
    )

    fireEvent.change(incomeMinimum, { target: { value: '' } })
    fireEvent.change(existingRelationship, { target: { value: '' } })
    expect(incomeMaximum).toBeDisabled()
    expect(onChange.mock.lastCall?.[0].details).toEqual({
      bonus_amount: { amount: 12_300, currency: 'usd' },
      stated_income_range: null,
    })

    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'cad' } })
    expect(onCurrencyChange).toHaveBeenCalledWith('cad')
  })

  it('keeps explicit profile clears through later edits', () => {
    const { onChange } = renderFields('credit_card')
    const score = screen.getByLabelText('Credit score range')
    fireEvent.change(score, { target: { value: '740-799' } })
    fireEvent.change(score, { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Attempt'), { target: { value: 'apply' } })
    expect(onChange.mock.lastCall?.[0].typedFields.credit_score_range).toBeNull()
  })

  it('stores a free-form outcome and month date together', () => {
    const { onChange } = renderFields(null)

    fireEvent.change(screen.getByLabelText('What happened?'), {
      target: { value: 'We found a new trail' },
    })
    fireEvent.change(screen.getByLabelText('Date precision'), { target: { value: 'month' } })
    fireEvent.change(screen.getByLabelText('Date', { exact: true }), {
      target: { value: '2026-11' },
    })

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        outcomeText: 'We found a new trail',
        occurredPrecision: 'month',
        occurredOn: '2026-11-01',
      }),
    )
  })
})
