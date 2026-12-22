import { describe, expect, it } from 'vitest'
import { moneyRangeSchema, moneySchema } from './json-schemas.mts'
import { experienceFieldSchema } from './template-schema.mts'
import { EXPERIENCE_TEMPLATES } from './templates.mts'

function fieldSchemas(templateKey: keyof typeof EXPERIENCE_TEMPLATES) {
  const template = EXPERIENCE_TEMPLATES[templateKey]
  return Object.fromEntries(
    [...template.fields, ...template.typedFields].map(field => [
      field.id,
      experienceFieldSchema(field),
    ]),
  )
}

describe('experience monetary schemas', () => {
  it('uses nested money values for credit cards', () => {
    expect(fieldSchemas('credit_card')).toMatchObject({
      credit_limit: moneySchema,
      total_credit_limit_all_cards: moneySchema,
    })
  })

  it('uses nested money values and free money ranges for bank accounts', () => {
    expect(fieldSchemas('bank_account')).toMatchObject({
      stated_income_range: moneyRangeSchema,
      bonus_amount: moneySchema,
      minimum_balance_requirement: moneySchema,
    })
  })
})
