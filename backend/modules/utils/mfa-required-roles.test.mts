import { describe, expect, it } from 'vitest'
import { isMfaRequiredRole, withoutMfaRequiredRoles } from './mfa-required-roles.mts'

describe('roles that need a second factor', () => {
  it('covers administrators and site moderators only', () => {
    expect(isMfaRequiredRole('administrator')).toBe(true)
    expect(isMfaRequiredRole('moderator')).toBe(true)
    expect(isMfaRequiredRole('developer')).toBe(false)
  })

  it('keeps every other role', () => {
    expect(withoutMfaRequiredRoles(['moderator', 'investor', 'administrator'])).toEqual([
      'investor',
    ])
  })
})
