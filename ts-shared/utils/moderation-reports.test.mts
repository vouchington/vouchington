import { describe, expect, it } from 'vitest'
import {
  canFlagPostForProof,
  MODERATION_REPORT_REASON_OPTIONS,
  MODERATION_REPORT_REASONS,
} from './moderation-reports.mts'

describe('moderation report shared constants', () => {
  it('keeps reason options in the same order as reason values', () => {
    expect(MODERATION_REPORT_REASON_OPTIONS.map(option => option.value)).toEqual(
      MODERATION_REPORT_REASONS,
    )
  })

  it('keeps the catch-all reason last', () => {
    expect(MODERATION_REPORT_REASONS.at(-1)).toBe('other')
  })
})

describe('canFlagPostForProof', () => {
  it.each([
    [null, false],
    [{ verification_status: 'verified', membership_plan: null }, false],
    [{ verification_status: 'unverified', membership_plan: 'plus' }, false],
    [{ verification_status: 'verified', membership_plan: 'plus' }, true],
    [{ verification_status: 'verified', membership_plan: 'pro' }, true],
  ] as const)('checks identity and active paid plan for %j', (user, allowed) => {
    expect(canFlagPostForProof(user)).toBe(allowed)
  })
})
