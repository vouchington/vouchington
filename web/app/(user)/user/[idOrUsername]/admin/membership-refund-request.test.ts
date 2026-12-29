import { describe, expect, it } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { createRefundRequest, isDefiniteRefundRejection } from './membership-refund-request'
import type { RefundableCharge } from '@/types/api-responses'

const charge: RefundableCharge = {
  charge_id: 'ch_1',
  payment_intent_id: 'pi_1',
  invoice_id: 'in_1',
  amount: { amount: 10_000, currency: 'usd' },
  amount_refunded: { amount: 0, currency: 'usd' },
  created_at: '2026-07-25T00:00:00.000Z',
  description: null,
}

describe('createRefundRequest', () => {
  it('parses the active locale decimal separator exactly', () => {
    expect(
      createRefundRequest(
        'user-1',
        charge,
        { reason: 'requested', cancel: false, amountStr: '12,34', note: '' },
        'pt',
      ),
    ).toMatchObject({
      amount: { amount: 1234, currency: 'usd' },
    })
  })

  it('rejects a zero partial refund before it reaches the API', () => {
    expect(() =>
      createRefundRequest(
        'user-1',
        charge,
        { reason: 'requested', cancel: false, amountStr: '0,00', note: '' },
        'fr',
      ),
    ).toThrow(/^Refund amount must be greater than zero$/)
  })

  it('converts a grouped Portuguese refund with a decimal comma to cents', () => {
    expect(
      createRefundRequest(
        'user-1',
        { ...charge, amount: { amount: 2_000_000, currency: 'usd' } },
        { reason: 'requested', cancel: false, amountStr: '12.345,67', note: '' },
        'pt',
      ),
    ).toMatchObject({ amount: { amount: 1_234_567, currency: 'usd' } })
  })

  it.each([
    ['pt', '12.345'],
    ['en', '1,234'],
  ])('rejects an ambiguous %s refund of %s', (locale, amountStr) => {
    expect(() =>
      createRefundRequest(
        'user-1',
        charge,
        { reason: 'requested', cancel: false, amountStr, note: '' },
        locale,
      ),
    ).toThrow(TypeError)
  })
})

describe('isDefiniteRefundRejection', () => {
  it('drops the stored attempt once its operation was closed without a refund', () => {
    const closed = new ApiError('closed', 409, { code: 'MEMBERSHIP_REFUND_CLOSED' })
    expect(isDefiniteRefundRejection(closed, false)).toBe(true)
    expect(isDefiniteRefundRejection(new ApiError('generic', 409), false)).toBe(false)
  })
})
