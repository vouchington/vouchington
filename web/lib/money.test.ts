import { describe, expect, it } from 'vitest'
import {
  compatibleMoneyInputValue,
  formatMoney,
  formatMoneyList,
  majorUnitsInputValue,
  monthlyEquivalent,
  parseMajorUnitMoneyDraft,
} from './money'

describe('web money formatting', () => {
  it('formats and parses each currency at its catalog precision', () => {
    expect(formatMoney({ amount: 12_345, currency: 'usd' }, 'en-US')).toBe('$123.45')
    expect(formatMoney({ amount: 12_345, currency: 'jpy' }, 'en-US')).toBe('¥12,345')
    expect(parseMajorUnitMoneyDraft('12.34', 'usd', 'en')).toEqual({
      accepted: true,
      money: { amount: 1234, currency: 'usd' },
    })
    expect(parseMajorUnitMoneyDraft('12.34', 'jpy', 'en')).toEqual({ accepted: false })
  })

  it.each(['en', 'es', 'fr', 'pt'])(
    'fills an input with a value that parses back in %s',
    locale => {
      const money = { amount: 123_456, currency: 'usd' } as const
      expect(parseMajorUnitMoneyDraft(majorUnitsInputValue(money, locale), 'usd', locale)).toEqual({
        accepted: true,
        money,
      })
    },
  )

  it('joins the totals of several currencies and shows zero when there are none', () => {
    expect(
      formatMoneyList(
        [
          { amount: '180143985094819820000', currency: 'usd', scale: 6 },
          { amount: '5000000', currency: 'jpy', scale: 6 },
        ],
        'en-US',
      ),
    ).toBe('$180,143,985,094,819.82, ¥5')
    expect(formatMoneyList([], 'en-US')).toBe('0')
  })

  it('derives input precision and clears drafts unsupported by a selected currency', () => {
    expect(compatibleMoneyInputValue('12.34', 'jpy', 'en')).toBe('')
    expect(compatibleMoneyInputValue('12.00', 'jpy', 'en')).toBe('')
    expect(compatibleMoneyInputValue('12.', 'jpy', 'en')).toBe('')
    expect(compatibleMoneyInputValue('12.34', 'usd', 'en')).toBe('12.34')
    expect(compatibleMoneyInputValue('12,34', 'usd', 'es')).toBe('12,34')
  })

  it.each([
    [10_000, 'usd', '$8.33'],
    [500, 'usd', '$0.42'],
    [12_000, 'usd', '$10.00'],
    [10_002, 'jpy', '¥834'],
    [Number.MAX_SAFE_INTEGER, 'usd', '$7,505,999,378,950.83'],
  ] as const)(
    'rounds a yearly %i %s price half up to the minor unit per month',
    (amount, currency, expected) => {
      expect(monthlyEquivalent({ amount, currency }, 'en-US')).toBe(expected)
    },
  )
})
