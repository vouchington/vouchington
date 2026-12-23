/**
 * Site roles whose authority needs a second factor. Every place that gives or takes away that
 * authority goes through this module, so adding a role here covers all of them.
 */
export const MFA_REQUIRED_ROLES: readonly string[] = ['administrator', 'moderator']

export function isMfaRequiredRole(role: string): boolean {
  return MFA_REQUIRED_ROLES.includes(role)
}

/** The roles a principal keeps when it has not proved a second factor. */
export function withoutMfaRequiredRoles(roles: readonly string[]): string[] {
  return roles.filter(role => !isMfaRequiredRole(role))
}
