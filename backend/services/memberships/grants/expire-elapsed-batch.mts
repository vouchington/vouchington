import type { QueryOptions } from '@data-stores/psql/types'
import { getMembershipWorkLimits } from '../work-limits.mts'
import { beginTransaction, write } from '@data-stores/psql'
import { enqueueDeliverMembershipEntitlementEffectsBestEffort } from '@queues/memberships/enqueues'
import sql from 'sql-template-strings'
import { expireElapsedMemberships, type MembershipExpiryResult } from './expire-elapsed.mts'

export async function expireElapsedMembershipsBatch(
  batchSize = getMembershipWorkLimits().batchSize,
): Promise<MembershipExpiryResult> {
  const userIds = await getElapsedMembershipUserIdsBatch(batchSize)
  const result = await expireElapsedMembershipsForUsers(userIds)
  return {
    expired: result.expired,
    hasMore: result.hasMore || (await elapsedMembershipWorkRemains()),
  }
}

async function elapsedMembershipWorkRemains(): Promise<boolean> {
  const { rows } = await write(sql`/* expireElapsedMembershipsBatch:hasMore */
    SELECT 1 FROM memberships membership
    JOIN membership_sources source ON source.id = membership.membership_source_id
    WHERE source.source_kind = 'admin_grant'
      AND membership.projection_ended_at IS NULL AND membership.cancelled_at IS NULL
      AND membership.expired_at IS NULL AND membership.expires_at IS NOT NULL
      AND membership.expires_at <= CURRENT_TIMESTAMP
    LIMIT 1`)
  return rows.length > 0
}

export async function getElapsedMembershipUserIdsBatch(
  batchSize: number,
  options: QueryOptions = {},
): Promise<string[]> {
  if (!Number.isInteger(batchSize) || batchSize < 1)
    throw new RangeError('Membership expiry batch size must be a positive integer')
  const { rows } = await write(
    sql`/* expireElapsedMembershipsBatch: candidates */
      WITH candidates AS MATERIALIZED (
        SELECT membership.user_id FROM memberships membership
        INNER JOIN membership_sources source ON source.id = membership.membership_source_id
        WHERE source.source_kind = 'admin_grant'
          AND membership.projection_ended_at IS NULL AND membership.cancelled_at IS NULL
          AND membership.expired_at IS NULL AND membership.expires_at IS NOT NULL
          AND membership.expires_at <= CURRENT_TIMESTAMP
        ORDER BY membership.expires_at, membership.id LIMIT ${batchSize}
      )
      SELECT user_row.id AS user_id FROM users user_row
      WHERE user_row.id IN (SELECT user_id FROM candidates)
      ORDER BY user_row.id LIMIT ${batchSize}`,
    options,
  )
  const result = (rows as Array<{ user_id: string }>).map(row => row.user_id)
  return result
}

export async function expireElapsedMembershipsForUsers(
  userIds: string[],
  limits = getMembershipWorkLimits(),
): Promise<MembershipExpiryResult> {
  let expired = 0
  const selected = userIds.slice(0, limits.maxBatches)
  for (const userId of selected) {
    // eslint-disable-next-line no-await-in-loop
    expired += await expireElapsedMembershipsForUserInTransaction(userId)
  }
  if (expired > 0) await enqueueDeliverMembershipEntitlementEffectsBestEffort()
  return { expired, hasMore: selected.length < userIds.length }
}

async function expireElapsedMembershipsForUserInTransaction(userId: string): Promise<number> {
  await using transaction = await beginTransaction()
  const result = await expireElapsedMemberships(userId, transaction)
  await transaction.commit()
  return result.expired
}
