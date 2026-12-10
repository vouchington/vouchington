import * as AjvModule from 'ajv'
import * as addFormatsModule from 'ajv-formats'
import { describe, expect, it } from 'vitest'
import { EXPERIENCE_TEMPLATES } from '@ts-shared/experiences'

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
