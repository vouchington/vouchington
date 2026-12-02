import { describe, expect, it } from 'vitest'
import { canUpgradeContributionLimit } from './can-upgrade.mts'

describe('canUpgradeContributionLimit', () => {
  it('returns true for a free viewer with no paid plan', () => {
    expect(canUpgradeContributionLimit({ roles: [] }, null)).toBe(true)
    expect(canUpgradeContributionLimit({ roles: ['moderator'] }, null)).toBe(true)
  })

  it.each(['plus', 'pro'] as const)('returns false for a %s member', plan => {
    expect(canUpgradeContributionLimit({ roles: [] }, plan)).toBe(false)
  })

  it('returns false for an administrator regardless of membership plan', () => {
    expect(canUpgradeContributionLimit({ roles: ['administrator'] }, null)).toBe(false)
    expect(canUpgradeContributionLimit({ roles: ['administrator'] }, 'plus')).toBe(false)
    expect(canUpgradeContributionLimit({ roles: ['administrator'] }, 'pro')).toBe(false)
  })
})
