import { describe, expect, it } from 'vitest'
import { getPostStructuredData, hasExperienceSubmissionChanged } from '../structured-data'

describe('experience submission currency', () => {
  const saved = {
    experience_template_key: 'credit_card',
    structured_data: { topic_ids: ['credit-card'], attempt: 'apply' },
  }

  it('detects the explicit choice of USD on a report saved without a currency', () => {
    const draft = {
      experienceTemplateKey: 'credit_card',
      structuredData: { ...saved.structured_data },
    }
    expect(hasExperienceSubmissionChanged(draft, saved)).toBe(false)
    expect(
      hasExperienceSubmissionChanged(
        {
          ...draft,
          structuredData: { ...draft.structuredData, currency: 'usd' },
        },
        saved,
      ),
    ).toBe(true)
  })

  it('uses the displayed currency when serializing another field edit', () => {
    expect(
      getPostStructuredData(
        {
          experienceTemplateKey: 'credit_card',
          structuredData: { ...saved.structured_data, result: 'approved' },
        },
        'jpy',
      ).currency,
    ).toBe('jpy')
  })
})
