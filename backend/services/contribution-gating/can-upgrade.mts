import type { BasicUser } from '@voucha/types/entities/user'
import type { ContributionLimitMembershipPlan } from './limit-types.mts'

/**
 * Whether upgrading to a paid membership plan can lift contribution gates or limits for this
 * viewer. Administrators and active paid members (Plus, Pro) already have staff or paid limits and
 * are not offered plan upgrades.
 */
export function canUpgradeContributionLimit(
  currentUser: Pick<BasicUser, 'roles'>,
  membershipPlan: ContributionLimitMembershipPlan,
): boolean {
  if (currentUser.roles.includes('administrator')) return false
  return membershipPlan === null
}
