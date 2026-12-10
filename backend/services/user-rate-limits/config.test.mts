import { describe, expect, it } from 'vitest'
import { rateLimitConfig } from './config.mts'

describe('user rate-limit config', () => {
  it('leaves enablement to the route-rate-limit kill switch', () => {
    expect(rateLimitConfig.fieldTypes).not.toHaveProperty('enabled')
    expect(rateLimitConfig.defaultFields).not.toHaveProperty('enabled')
  })

  it('defaults the most restrictive sensitive tiers to a threshold of five', () => {
    expect(rateLimitConfig.defaultFields.sensitive_tier0).toBe(5)
    expect(rateLimitConfig.defaultFields.sensitive_tier1).toBe(5)
  })

  it('starts post type cooldowns disabled with the specified tier gaps', () => {
    expect(rateLimitConfig.defaultFields.post_type_cooldowns_enabled).toBe(false)
    for (const tier of [0, 1, 2, 3, 4, 5]) {
      const gap = (kind: string) => rateLimitConfig.defaultFields[`${kind}_tier${tier}_gap_seconds`]
      expect(gap('experience')).toBe(604_800)
      expect(gap('experience_follow_up')).toBe(86_400)
      expect(gap('review')).toBe(2_592_000)
      expect(gap('discussion')).toBe([604_800, 604_800, 259_200, 259_200, 86_400, 86_400][tier])
      expect(gap('comment')).toBe([1_800, 1_800, 900, 900, 300, 300][tier])
      expect(gap('own_post_comment')).toBe([300, 300, 60, 60, 30, 30][tier])
    }
  })
})
