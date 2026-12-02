import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type {
  ContributionDailyOnlyPolicy,
  ContributionPolicy,
  ContributionPolicySource,
  ContributionPolicyWindow,
} from './policy.mts'
import {
  contributionQuotaSource,
  readAdmissionRetryAfterSeconds,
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
  const quotaSource = contributionQuotaSource(source)
  const counts =
    await query<ContributionAdmissionDailyQuotaCounts>(sql`/* assertContributionAdmissionCapacity.dailyOnly */
    WITH observed_at AS (SELECT clock_timestamp() AS value)
    SELECT
      COUNT(*) FILTER (WHERE source <> 'comment' AND committed_at >= observed_at.value - (${policy.global.windowSeconds} * INTERVAL '1 second')) AS global_daily,
      COUNT(*) FILTER (WHERE source = ${quotaSource} AND committed_at >= observed_at.value - (${policy.type.windowSeconds} * INTERVAL '1 second')) AS type_daily
    FROM post_admission_quota_consumptions
    CROSS JOIN observed_at
    WHERE actor_user_id = ${actorId}`)
  const row = counts.rows[0]
  if (!row) throw new Error('Contribution admission quota counts were not returned')
  if (exceedsLimit(row.global_daily, policy.global) || exceedsLimit(row.type_daily, policy.type)) {
    const capacityPolicy: ContributionPolicy = {
      global: { short: { limit: -1, windowSeconds: 86_400 }, daily: policy.global },
      type: { short: { limit: -1, windowSeconds: 86_400 }, daily: policy.type },
    }
    const retryAfterSeconds = await readAdmissionRetryAfterSeconds(
      query,
      actorId,
      quotaSource,
      capacityPolicy,
    )
    throw createContributionLimitExceededError(retryAfterSeconds ?? undefined)
  }
}

type ContributionAdmissionDailyQuotaCounts = {
  global_daily: string
  type_daily: string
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

function exceedsLimit(count: string, window: ContributionPolicyWindow): boolean {
  return window.limit !== -1 && Number(count) >= window.limit
}
