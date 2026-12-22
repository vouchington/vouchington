import { describe, expect, it } from 'vitest'
import { validateExperienceSubmission } from './validate-submission.mts'

const validCreditCard = {
  attempt: 'apply',
  application_date: '2026-01-15',
  currency: 'usd',
  topic_ids: ['01234567-89ab-7def-0123-456789abcdef'],
  result: 'approved',
  credit_score_range: '670-739',
}

function validate(data: unknown) {
  return validateExperienceSubmission('credit_card', data, 5)
}

describe('validateExperienceSubmission stated_income_range', () => {
  it('rejects equal bounds', () => {
    expect(() =>
      validate({
        ...validCreditCard,
        stated_income_range: {
          minimum: { amount: 5_000_000, currency: 'usd' },
          maximum: { amount: 5_000_000, currency: 'usd' },
        },
      }),
    ).toThrow('Invalid experience money range')
  })

  it('rejects a maximum below the minimum', () => {
    expect(() =>
      validate({
        ...validCreditCard,
        stated_income_range: {
          minimum: { amount: 5_000_000, currency: 'usd' },
          maximum: { amount: 4_999_999, currency: 'usd' },
        },
      }),
    ).toThrow('Invalid experience money range')
  })

  it('rejects mismatched currencies', () => {
    expect(() =>
      validate({
        ...validCreditCard,
        stated_income_range: {
          minimum: { amount: 5_000_000, currency: 'usd' },
          maximum: { amount: 7_500_000, currency: 'cad' },
        },
      }),
    ).toThrow('Invalid experience money range')
  })

  it('accepts an open-ended range', () => {
    expect(() =>
      validate({
        ...validCreditCard,
        stated_income_range: {
          minimum: { amount: 5_000_000, currency: 'usd' },
          maximum: null,
        },
      }),
    ).not.toThrow()
  })
})
