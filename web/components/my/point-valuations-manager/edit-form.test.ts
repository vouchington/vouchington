import { describe, expect, it } from 'vitest'
import { MAX_POINT_VALUE_MICROUNITS } from '@ts-shared/money'
import type { PointValuation } from '@/types/my'
import { parsePointValuationInput, pointValuationEditForm } from './edit-form'

describe('parsePointValuationInput', () => {
  it('accepts the point-valuation business maximum', () => {
    expect(parsePointValuationInput('9999.999999', 'usd', 'en')).toEqual({
      amount: MAX_POINT_VALUE_MICROUNITS,
      currency: 'usd',
      scale: 6,
    })
  })

  it('rejects one microunit above the point-valuation business maximum', () => {
    expect(() => parsePointValuationInput('10000', 'usd', 'en')).toThrow(RangeError)
  })

  it('parses a comma-decimal point valuation without losing microunits', () => {
    expect(parsePointValuationInput('0,035', 'usd', 'fr')).toEqual({
      amount: 35_000,
      currency: 'usd',
      scale: 6,
    })
  })

  it.each(['es', 'pt'])('rejects an ambiguous grouped-looking dot value in %s', locale => {
    expect(() => parsePointValuationInput('9.999', 'usd', locale)).toThrow(
      /^Money must not contain an ambiguous grouping separator$/,
    )
  })

  it.each(['es', 'pt'])('keeps an unambiguous canonical dot valuation in %s', locale => {
    expect(parsePointValuationInput('0.035', 'usd', locale)).toEqual({
      amount: 35_000,
      currency: 'usd',
      scale: 6,
    })
  })
})

describe('pointValuationEditForm', () => {
  it.each(['en', 'es', 'fr', 'pt'])('fills a value that saves back unchanged in %s', locale => {
    const valuation: PointValuation = {
      id: 'valuation-1',
      rewards_program_id: 'program-1',
      value_per_point: { amount: 1_234_000, currency: 'usd', scale: 6 },
      note: null,
      rewards_program: { id: 'program-1', name: 'Rewards', slug: 'rewards' },
    }
    const form = pointValuationEditForm(valuation, locale)
    expect(parsePointValuationInput(form.value_per_point, form.currency, locale)).toEqual(
      valuation.value_per_point,
    )
  })
})
