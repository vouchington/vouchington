import { getContributionStatus } from '@services/contribution-gating/assert'
import { consumeVoteRelationQuota } from '@services/contribution-gating/vote-relation-admission'
import { createCodedError } from '@vouchington/sentry'
import {
  EMAIL_VERIFICATION_REQUIRED,
  NEUTRAL_REQUIRES_EXISTING_BALLOT,
} from '@modules/on-error/error-codes'
import { createPlatformAccountVoteForbiddenError } from './shared/index.mts'
import { isPlatformAccount } from '@services/users'
import type { PrivateUser } from '@services/users/types'

export function assertOfficialVoteMutationAccess(
  currentUser: PrivateUser,
  isClear: boolean,
  officialAccountAllowed: boolean,
): void {
  if (!isClear && !officialAccountAllowed && isPlatformAccount(currentUser)) {
    throw createPlatformAccountVoteForbiddenError()
  }
}

export function assertNeutralRequiresExistingBallot(
  choice: string | null,
  currentVote: { choice: string } | null,
): void {
  if (choice === 'neutral' && currentVote === null) {
    throw createCodedError(
      422,
      'Neutral retracts an existing ballot and cannot be a first vote.',
      NEUTRAL_REQUIRES_EXISTING_BALLOT,
    )
  }
}

/** Checks that the member may contribute, then charges the vote to their quota. */
export async function admitVoteContribution(
  currentUser: PrivateUser,
  options: { isAdmin: boolean; bypassContributionGating: boolean },
): Promise<void> {
  const membershipPlan = currentUser.membership_plan ?? null
  if (!options.bypassContributionGating) {
    const contributionStatus = await getContributionStatus(currentUser, {
      membershipPlan,
      skipAccountAgeGate: true,
    })
    if (!contributionStatus.allowed) {
      throw createCodedError(
        403,
        'A verified non-disposable email address is required to vote.',
        EMAIL_VERIFICATION_REQUIRED,
      )
    }
  }
  await consumeVoteRelationQuota(currentUser.id, options.isAdmin, membershipPlan)
}
