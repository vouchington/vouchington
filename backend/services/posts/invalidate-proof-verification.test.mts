import { describe, expect, it } from 'vitest'
import type { Post, UpdatePostChanges } from './types.mts'
import { experienceProofFactsChanged } from './invalidate-proof-verification.mts'

const post = {
  experience_template_key: 'bank_account',
  structured_data: {
    result: 'approved',
    application_date: '2026-01-02',
    occurred_precision: 'day',
  },
} as unknown as Post

const resend = (structured_data: Record<string, unknown>) =>
  ({ experience_template_key: 'bank_account', structured_data }) as unknown as UpdatePostChanges

describe('experienceProofFactsChanged', () => {
  it('keeps verification when a resend leaves out the stored day precision and null fields', () => {
    const changes = resend({
      result: 'approved',
      application_date: '2026-01-02',
      outcome_text: null,
      bonus_requirements: null,
    })

    expect(experienceProofFactsChanged(post, changes)).toBe(false)
  })

  it.each([
    ['a changed fact', { result: 'denied', application_date: '2026-01-02' }],
    ['a removed fact', { result: null, application_date: '2026-01-02' }],
    ['an added fact', { result: 'approved', application_date: '2026-01-02', attempt: 'new' }],
    [
      'another precision',
      { result: 'approved', application_date: '2026-01-02', occurred_precision: 'month' },
    ],
  ])('drops verification for %s', (_label, structuredData) => {
    expect(experienceProofFactsChanged(post, resend(structuredData))).toBe(true)
  })
})
