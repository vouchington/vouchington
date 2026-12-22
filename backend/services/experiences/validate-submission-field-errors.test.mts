import { describe, it, expect } from 'vitest'
import { validateExperienceSubmission } from './validate-submission.mts'

const CARD_ID = '01234567-89ab-7def-0123-456789abcdef'
const validCreditCard = {
  attempt: 'apply',
  application_date: '2026-01-15',
  currency: 'usd',
  topic_ids: [CARD_ID],
  result: 'approved',
  credit_score_range: '670-739',
}

function thrownBy(fn: () => unknown): unknown {
  try {
    fn()
  } catch (err) {
    return err
  }
  return undefined
}

function validate(data: unknown) {
  return validateExperienceSubmission('credit_card', data, 5)
}

describe('validateExperienceSubmission errors', () => {
  it('throws coded errors that name the failing field', () => {
    const { result: _r, ...noResult } = validCreditCard
    expect(thrownBy(() => validate(noResult))).toMatchObject({
      status: 422,
      code: 'STRUCTURED_DATA_FIELD_REQUIRED',
      field: 'result',
    })
    expect(
      thrownBy(() => validate({ ...validCreditCard, credit_score_range: '500-600' })),
    ).toMatchObject({ code: 'STRUCTURED_DATA_INVALID', field: 'credit_score_range' })
    expect(
      thrownBy(() =>
        validate({
          ...validCreditCard,
          stated_income_range: { minimum: { amount: -1, currency: 'usd' }, maximum: null },
        }),
      ),
    ).toMatchObject({
      code: 'STRUCTURED_DATA_INVALID',
      field: 'stated_income_range.minimum.amount',
    })
  })
})
