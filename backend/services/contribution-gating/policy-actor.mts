import { getNewAccountWaitEnd, type AccountAgeSubject } from './account-age.mts'
import type { ContributionLimitMembershipPlan, ContributionLimitTier } from './limit-types.mts'

const contributionPolicyActorBrand = Symbol('contributionPolicyActor')

export type ContributionPolicyActor = Readonly<{
  [contributionPolicyActorBrand]: true
  tier: Exclude<ContributionLimitTier, 'admin'>
}>

export function createContributionPolicyActor(
  user: AccountAgeSubject,
  membershipPlan: ContributionLimitMembershipPlan,
  now = Date.now(),
): ContributionPolicyActor {
  if (membershipPlan === 'pro') return createActor('pro')
  if (membershipPlan === 'plus') return createActor('plus')
  return createActor(getNewAccountWaitEnd(user, now) ? 'just_joined' : 'free')
}

function createActor(tier: Exclude<ContributionLimitTier, 'admin'>): ContributionPolicyActor {
  return { [contributionPolicyActorBrand]: true, tier }
}
