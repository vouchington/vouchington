import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { defineQueryContract, queryEnum } from '@vouchington/pagination'
import { apiQuery } from '../../api-query-contract.mts'
import { requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { isAdminUser } from '@services/users'
import { getContributionStatus } from '@services/contribution-gating/assert'
import { canUpgradeContributionLimit } from '@services/contribution-gating/can-upgrade'
import { getVoteRelationQuota } from '@services/contribution-gating/vote-relation-admission'
import { getContributionActionLimitStatus } from '@services/contribution-gating/limits'
import { getContributionAdmissionCapacityStatus } from '@services/contribution-gating/admission-capacity-status'
import { getContributionPolicyConfigSnapshot } from '@services/contribution-gating/limits-config'
import { createContributionPolicyActor } from '@services/contribution-gating/policy-actor'
import {
  resolveContributionPolicy,
  type ContributionPolicySource,
} from '@services/contribution-gating/policy'
import {
  contributionLimitActions,
  type ContributionLimitAction,
} from '@services/contribution-gating/limit-types'

// `parseContributionLimitAction` owns the `action` status (400), so it runs first and the schema
// validates the value it accepted.
const contributionStatusQuery = defineQueryContract({
  action: queryEnum(contributionLimitActions, {
    description: 'Also return this action limit; an unknown action is rejected with 400.',
  }),
})

// GET /api/v1/my/contribution-status
app.route('/api/v1/my/contribution-status').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/contribution-status', contributionStatusQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/contribution-status')

  const action = parseContributionLimitAction(ctx, ctx.query.action)
  validateRequestContract(ctx, 'GET:/api/v1/my/contribution-status', {
    query: action ? { action } : {},
  })

  const membershipPlan = currentUser.membership_plan ?? null
  const isAdmin = isAdminUser(currentUser)
  const source = sourceForContributionAction(action)
  const actionLimit = action
    ? getContributionActionLimitStatus(currentUser, membershipPlan, action)
    : null
  const [contribution_status, daily_quota, action_limit] = await Promise.all([
    getContributionStatus(currentUser, { membershipPlan }),
    actionLimit
      ? actionLimit.then(status => status.daily_window)
      : getVoteRelationQuota(currentUser.id, isAdmin, membershipPlan),
    actionLimit,
  ])
  const admission =
    !contribution_status.allowed || isAdmin
      ? { allowed: contribution_status.allowed }
      : await getContributionAdmissionCapacityStatus(
          currentUser.id,
          source,
          resolveContributionPolicy(
            getContributionPolicyConfigSnapshot(),
            createContributionPolicyActor(currentUser.id, membershipPlan),
            source,
          ),
        )

  ctx.json({
    contribution_status,
    daily_quota,
    ...(action_limit ? { action_limit } : {}),
    admission: {
      allowed: admission.allowed,
      ...(admission.reason ? { reason: admission.reason } : {}),
      ...(admission.retryAfterSeconds ? { retry_after_seconds: admission.retryAfterSeconds } : {}),
    },
    can_upgrade: canUpgradeContributionLimit(currentUser, membershipPlan),
  })
})

function parseContributionLimitAction(
  ctx: Context,
  value: unknown,
): ContributionLimitAction | null {
  if (value === undefined) return null
  if (typeof value !== 'string') ctx.throw(400, 'Invalid action')
  if (contributionLimitActions.includes(value as ContributionLimitAction)) {
    return value as ContributionLimitAction
  }
  ctx.throw(400, 'Invalid action')
  return null
}

function sourceForContributionAction(
  action: ContributionLimitAction | null,
): ContributionPolicySource {
  if (action === 'review' || action === 'comment' || action === 'experience') return action
  if (action === 'topic_recommendation') return action
  return 'discussion'
}
