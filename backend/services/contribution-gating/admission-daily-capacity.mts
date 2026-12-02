import type { TransactionQuery } from '@data-stores/psql'
import type {
  ContributionDailyOnlyPolicy,
  ContributionPolicy,
  ContributionPolicySource,
  ContributionPolicyWindow,
} from './policy.mts'
import {
  contributionAdmissionCapacityStatusStatement,
  contributionQuotaSource,
  type ContributionCapacityStatusRow,
} from './admission-capacity-query.mts'
import { createContributionLimitExceededError } from './limits-helpers.mts'

export async function assertDailyOnlyContributionAdmissionCapacity(
  query: TransactionQuery,
  actorId: string,
  source: ContributionPolicySource,
  policy: ContributionDailyOnlyPolicy,
): Promise<void> {
  assertPolicyWindow(policy.global)
  assertPolicyWindow(policy.type)
  if (policy.global.limit === 0 || policy.type.limit === 0) {
    throw createContributionLimitExceededError()
  }
  const quotaSource = contributionQuotaSource(source)
  const capacityPolicy: ContributionPolicy = {
    global: { short: { limit: -1, windowSeconds: 86_400 }, daily: policy.global },
    type: { short: { limit: -1, windowSeconds: 86_400 }, daily: policy.type },
  }
  const result = await query<ContributionCapacityStatusRow>(
    contributionAdmissionCapacityStatusStatement(actorId, quotaSource, capacityPolicy),
  )
  const status = result.rows[0]
  if (!status) throw new Error('Contribution admission capacity status was not returned')
  if (!status.allowed) {
    const seconds = Number(status.retry_after_seconds)
    throw createContributionLimitExceededError(
      Number.isInteger(seconds) && seconds > 0 ? seconds : undefined,
    )
  }
}

function assertPolicyWindow(window: ContributionPolicyWindow): void {
  if (
    !Number.isInteger(window.limit) ||
    window.limit < -1 ||
    !Number.isInteger(window.windowSeconds) ||
    window.windowSeconds <= 0 ||
    window.windowSeconds > 86_400
  )
    throw new Error('Invalid contribution admission policy')
}
