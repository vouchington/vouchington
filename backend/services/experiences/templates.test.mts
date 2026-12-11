import * as AjvModule from 'ajv'
import * as addFormatsModule from 'ajv-formats'
import { describe, expect, it } from 'vitest'
import { EXPERIENCE_TEMPLATES } from '@ts-shared/experiences'
import { validateExperienceSubmission } from './validate-submission.mts'

const AjvCtor = (AjvModule.default ?? AjvModule) as unknown as typeof AjvModule.Ajv
const addFormats = (addFormatsModule.default ?? addFormatsModule) as unknown as (
  ajv: InstanceType<typeof AjvModule.Ajv>,
) => InstanceType<typeof AjvModule.Ajv>

describe('experience template details', () => {
  it('compiles each template schema and rejects unknown fields', () => {
    const ajv = new AjvCtor()
    addFormats(ajv)
    const templates = Object.values(EXPERIENCE_TEMPLATES)
    expect(templates).toHaveLength(7)
    for (const template of templates) {
      const validate = ajv.compile(template.detailsSchema)
      expect(validate({})).toBe(true)
      expect(validate({ unexpected: 'value' })).toBe(false)
      for (const field of template.typedFields) {
        expect(validate({ [field.id]: null })).toBe(false)
      }
    }
  })

  it('validates optional display details using their field definitions', () => {
    const ajv = new AjvCtor()
    addFormats(ajv)
    const validate = ajv.compile(EXPERIENCE_TEMPLATES.credit_card.detailsSchema)
    expect(validate({ application_method: 'online', hard_inquiries_12m: 2 })).toBe(true)
    expect(validate({ application_method: 'unknown' })).toBe(false)
    expect(validate({ hard_inquiries_12m: -1 })).toBe(false)
    expect(validate({ credit_score_range: '670-739' })).toBe(false)
  })
})

describe('financial experience submission', () => {
  const submission = {
    topic_ids: ['019f0000-0000-7000-8000-000000000001'],
    attempt: 'apply',
    result: 'approved',
    application_date: '2026-11-08',
    currency: 'usd',
    credit_limit: { amount: 500_000, currency: 'usd' },
    stated_income_range: {
      minimum: { amount: 4_500_000, currency: 'usd' },
      maximum: { amount: 6_500_000, currency: 'usd' },
    },
  }

  it('accepts money and a range denominated in the experience currency', () => {
    expect(validateExperienceSubmission('credit_card', submission, 1)).toEqual(submission.topic_ids)
  })

  it.each([
    ['credit limit', { credit_limit: { amount: 500_000, currency: 'cad' } }],
    [
      'income range',
      { stated_income_range: { minimum: { amount: 4_500_000, currency: 'cad' }, maximum: null } },
    ],
  ])('rejects a %s in a different currency', (_field, changes) => {
    expect(() =>
      validateExperienceSubmission('credit_card', { ...submission, ...changes }, 1),
    ).toThrow('Experience money must use its currency')
  })

  it('rejects a range whose bounds use different currencies', () => {
    expect(() =>
      validateExperienceSubmission(
        'credit_card',
        {
          ...submission,
          stated_income_range: {
            ...submission.stated_income_range,
            maximum: { amount: 6_500_000, currency: 'cad' },
          },
        },
        1,
      ),
    ).toThrow('Invalid experience money range')
  })
})
