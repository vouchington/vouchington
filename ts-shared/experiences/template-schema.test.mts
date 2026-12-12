import { describe, expect, it } from 'vitest'
import { moneyRangeSchema, moneySchema } from './json-schemas.mts'
import { experienceFieldSchema, type ExperienceField } from './template-schema.mts'
import { toBuiltInExperienceTemplateKey } from './template-labels.mts'
import {
  EXPERIENCE_OUTCOME_KEYS,
  EXPERIENCE_TEMPLATES,
  findExperienceTemplateForGuide,
} from './templates.mts'

describe('experience template schema', () => {
  it('accepts a registered template key and rejects missing or inherited values', () => {
    expect(toBuiltInExperienceTemplateKey('employer')).toBe('employer')
    expect(toBuiltInExperienceTemplateKey(null)).toBeNull()
    expect(toBuiltInExperienceTemplateKey('toString')).toBeNull()
  })

  const fieldBase = { id: 'example', labelKey: 'example' }
  const cases = [
    [
      { ...fieldBase, kind: 'choice', options: [{ value: 'yes', labelKey: 'yes' }] },
      { type: 'string', enum: ['yes'] },
    ],
    [{ ...fieldBase, kind: 'money' }, moneySchema],
    [{ ...fieldBase, kind: 'money_range' }, moneyRangeSchema],
    [
      { ...fieldBase, kind: 'date' },
      { type: 'string', format: 'date' },
    ],
    [{ ...fieldBase, kind: 'boolean' }, { type: 'boolean' }],
    [
      { ...fieldBase, kind: 'integer', minimum: 0, maximum: 10 },
      { type: 'integer', minimum: 0, maximum: 10 },
    ],
    [
      { ...fieldBase, kind: 'short_text', maxLength: 40 },
      { type: 'string', maxLength: 40 },
    ],
  ] satisfies [ExperienceField, object][]

  it.each(cases)('maps $0.kind to its JSON Schema', (field, schema) => {
    expect(experienceFieldSchema(field)).toEqual(schema)
  })

  it('defines display schemas and outcome ids for all built-in templates', () => {
    expect(Object.keys(EXPERIENCE_TEMPLATES)).toEqual([
      'credit_card',
      'bank_account',
      'airline_loyalty',
      'university',
      'employer',
      'citizenship_visa',
      'property_management',
    ])
    expect(EXPERIENCE_OUTCOME_KEYS).toEqual([
      'approved',
      'completed',
      'counter_offer',
      'denied',
      'offer',
      'pending',
      'retention_offer',
      'sign_up_bonus',
      'waitlisted',
    ])
    for (const template of Object.values(EXPERIENCE_TEMPLATES)) {
      expect(Object.keys(template.detailsSchema.properties)).toEqual(
        template.fields.map(field => field.id),
      )
    }
  })

  it('resolves guide slugs through the posting template registry', () => {
    expect(findExperienceTemplateForGuide('credit-cards')).toBe('credit_card')
    expect(findExperienceTemplateForGuide('universities')).toBe('university')
    expect(findExperienceTemplateForGuide('unregistered')).toBeUndefined()
  })
})
