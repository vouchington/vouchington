import { describe, it, expect } from 'vitest'
import { validateExperienceSubmission } from './validate-submission.mts'

const VALID_CARD_ID = '01234567-89ab-7def-0123-456789abcdef'
const VALID_BANK_ACCOUNT_ID = '01234567-89ab-7def-0123-456789abcde0'
const VALID_TOPIC_IDS = [
  VALID_CARD_ID,
  '01234567-89ab-7def-0123-456789abcde1',
  '01234567-89ab-7def-0123-456789abcde2',
  '01234567-89ab-7def-0123-456789abcde3',
  '01234567-89ab-7def-0123-456789abcde4',
  '01234567-89ab-7def-0123-456789abcde5',
]

const TOPIC_IDS_CAP = 5

const validCreditCard = {
  attempt: 'apply',
  application_date: '2026-01-15',
  currency: 'usd',
  topic_ids: [VALID_CARD_ID],
  result: 'approved',
  credit_score_range: '670-739',
}

const validBankAccount = {
  attempt: 'apply',
  application_date: '2026-03-01',
  currency: 'usd',
  topic_ids: [VALID_BANK_ACCOUNT_ID],
  result: 'approved',
}

function validate(templateKey: string, data: unknown, topicIdsMaxItems = TOPIC_IDS_CAP) {
  return validateExperienceSubmission(templateKey, data, topicIdsMaxItems)
}

describe('validateExperienceSubmission - credit_card', () => {
  it('accepts a minimal valid credit card experience', () => {
    expect(validate('credit_card', validCreditCard)).toEqual(validCreditCard.topic_ids)
  })

  it('accepts all optional credit card fields', () => {
    expect(
      validate('credit_card', {
        ...validCreditCard,
        stated_income_range: {
          minimum: { amount: 5_000_000, currency: 'usd' },
          maximum: { amount: 7_500_000, currency: 'usd' },
        },
        existing_relationship: true,
        hard_inquiries_12m: 2,
        cards_opened_24m: 3,
        credit_limit: { amount: 500_000, currency: 'usd' },
        total_credit_limit_all_cards: { amount: 1_000_000, currency: 'usd' },
        years_of_credit_history: 5,
        is_business_application: false,
        application_method: 'online',
        application_date: '2026-01-15',
      }),
    ).toEqual(validCreditCard.topic_ids)
  })

  it('rejects missing result', () => {
    const { result: _r, ...noResult } = validCreditCard
    expect(() => validate('credit_card', noResult)).toThrow(Error)
  })

  it('rejects invalid result', () => {
    expect(() => validate('credit_card', { ...validCreditCard, result: 'unknown' })).toThrow(Error)
  })

  it('rejects invalid credit_score_range', () => {
    expect(() =>
      validate('credit_card', {
        ...validCreditCard,
        credit_score_range: '500-600',
      }),
    ).toThrow(Error)
  })

  it('rejects negative hard_inquiries_12m', () => {
    expect(() => validate('credit_card', { ...validCreditCard, hard_inquiries_12m: -1 })).toThrow(
      Error,
    )
  })

  it('rejects non-integer credit_limit', () => {
    expect(() =>
      validate('credit_card', {
        ...validCreditCard,
        credit_limit: { amount: 1000.5, currency: 'usd' },
      }),
    ).toThrow(Error)
  })

  it('rejects invalid application_date format', () => {
    expect(() =>
      validate('credit_card', {
        ...validCreditCard,
        application_date: '01/15/2026',
      }),
    ).toThrow(Error)
  })

  it('rejects impossible calendar date', () => {
    expect(() =>
      validate('credit_card', {
        ...validCreditCard,
        application_date: '2026-02-30',
      }),
    ).toThrow(Error)
  })

  it('rejects fractional years_of_credit_history', () => {
    expect(() =>
      validate('credit_card', {
        ...validCreditCard,
        years_of_credit_history: 5.5,
      }),
    ).toThrow(Error)
  })

  it('rejects invalid application_method', () => {
    expect(() =>
      validate('credit_card', {
        ...validCreditCard,
        application_method: 'fax',
      }),
    ).toThrow(Error)
  })

  it('rejects non-UUID topic_ids', () => {
    expect(() =>
      validate('credit_card', { ...validCreditCard, topic_ids: ['not-a-uuid'] }),
    ).toThrow(Error)
  })

  it('rejects empty topic_ids', () => {
    expect(() => validate('credit_card', { ...validCreditCard, topic_ids: [] })).toThrow(Error)
  })

  it('accepts as many topic_ids as the cap allows', () => {
    expect(
      validate('credit_card', {
        ...validCreditCard,
        topic_ids: VALID_TOPIC_IDS.slice(0, TOPIC_IDS_CAP),
      }),
    ).toEqual(VALID_TOPIC_IDS.slice(0, TOPIC_IDS_CAP))
  })

  it('rejects topic_ids above the cap', () => {
    expect(() =>
      validate('credit_card', { ...validCreditCard, topic_ids: VALID_TOPIC_IDS.slice(0, 6) }),
    ).toThrow('Too many experience topics')
  })

  it('accepts more topic_ids when a higher runtime cap is provided', () => {
    const topicIds = VALID_TOPIC_IDS.slice(0, 6)
    expect(validate('credit_card', { ...validCreditCard, topic_ids: topicIds }, 6)).toEqual(
      topicIds,
    )
  })

  it.each([
    ['schema_version', 1],
    ['vertical', 'credit_card'],
  ])('rejects the removed version-1 field %s', (field, value) => {
    expect(() => validate('credit_card', { ...validCreditCard, [field]: value })).toThrow(
      expect.objectContaining({ status: 422, code: 'STRUCTURED_DATA_INVALID', field }),
    )
  })
})

describe('validateExperienceSubmission - bank_account', () => {
  it('accepts a minimal valid bank account experience', () => {
    expect(validate('bank_account', validBankAccount)).toEqual(validBankAccount.topic_ids)
  })

  it('accepts all optional bank account fields', () => {
    expect(
      validate('bank_account', {
        ...validBankAccount,
        account_type: 'checking',
        credit_score_range: '740-799',
        currency: 'jpy',
        stated_income_range: {
          minimum: { amount: 7_500_000, currency: 'jpy' },
          maximum: { amount: 10_000_000, currency: 'jpy' },
        },
        existing_relationship: false,
        bonus_amount: { amount: 20_000, currency: 'jpy' },
        bonus_requirements: 'Spend $500 in 90 days',
        minimum_balance_requirement: { amount: 100_000, currency: 'jpy' },
        direct_deposit_setup: true,
        application_date: '2026-03-01',
      }),
    ).toEqual(validBankAccount.topic_ids)
  })

  it('rejects missing result', () => {
    const { result: _r, ...noResult } = validBankAccount
    expect(() => validate('bank_account', noResult)).toThrow(Error)
  })

  it('rejects invalid result', () => {
    expect(() =>
      validate('bank_account', { ...validBankAccount, result: 'counter_offer' }),
    ).toThrow(Error)
  })

  it('rejects invalid account_type', () => {
    expect(() =>
      validate('bank_account', {
        ...validBankAccount,
        account_type: 'investment',
      }),
    ).toThrow(Error)
  })

  it('rejects bonus_requirements exceeding 500 chars', () => {
    expect(() =>
      validate('bank_account', {
        ...validBankAccount,
        bonus_requirements: 'x'.repeat(501),
      }),
    ).toThrow(Error)
  })

  it('rejects negative bonus_amount', () => {
    expect(() =>
      validate('bank_account', {
        ...validBankAccount,
        bonus_amount: { amount: -100, currency: 'usd' },
      }),
    ).toThrow(Error)
  })
})

describe('validateExperienceSubmission - input validation', () => {
  it('rejects an unknown experience template key', () => {
    expect(() => validate('mortgage', validCreditCard)).toThrow('Invalid experience_template_key')
  })

  it('rejects null data', () => {
    expect(() => validate('credit_card', null)).toThrow(Error)
  })

  it('rejects non-object data', () => {
    expect(() => validate('credit_card', 'string')).toThrow(Error)
  })
})
