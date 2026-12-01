import { describe, it, expect } from 'vitest'
import { assertValidStructuredData } from './validate.mts'

const CARD_ID = '01234567-89ab-7def-0123-456789abcdef'
const validCreditCard = {
  vertical: 'credit_card',
  schema_version: 1,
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

describe('assertValidStructuredData errors', () => {
  it('throws coded errors that name the failing field', () => {
    const { result: _r, ...noResult } = validCreditCard
    expect(thrownBy(() => assertValidStructuredData('credit_card', noResult))).toMatchObject({
      status: 422,
      code: 'STRUCTURED_DATA_FIELD_REQUIRED',
      field: 'result',
    })
    const { credit_score_range: _cr, ...noScore } = validCreditCard
    expect(thrownBy(() => assertValidStructuredData('credit_card', noScore))).toMatchObject({
      code: 'STRUCTURED_DATA_FIELD_REQUIRED',
      field: 'credit_score_range',
    })
    expect(
      thrownBy(() =>
        assertValidStructuredData('credit_card', { ...validCreditCard, result: 'unknown' }),
      ),
    ).toMatchObject({ code: 'STRUCTURED_DATA_INVALID', field: 'result' })
    expect(
      thrownBy(() =>
        assertValidStructuredData('credit_card', {
          ...validCreditCard,
          stated_income_range: { minimum: { amount: -1, currency: 'usd' }, maximum: null },
        }),
      ),
    ).toMatchObject({ code: 'STRUCTURED_DATA_INVALID', field: 'stated_income_range' })
  })
})
