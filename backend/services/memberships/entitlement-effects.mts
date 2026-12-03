import { getMembershipWorkLimit, membershipAdditionalWorkMaxValues } from './work-limits.mts'
import { markJwtStaleBatch } from '@data-stores/valkey/jwt-stale'
import {
  beginTransaction,
  runWithTransaction,
  write,
  type QueryExecutor,
  type QueryOptions,
  type TransactionQuery,
} from '@data-stores/psql'
import { enqueueBulkRecalculateUserVoteWeight } from '@queues/vote-aggregation/enqueues/vote-weight'
import sql from 'sql-template-strings'

const DELIVERY_CLAIM_TTL_SECONDS = 300

export type MembershipEntitlementEffect = {
  id: string
  userId: string
  deliveryClaimToken: string
}

export async function recordMembershipEntitlementEffects(
  effects: readonly { membershipChangeId: string; userId: string }[],
  query?: QueryExecutor,
): Promise<void> {
  if (effects.length === 0) return
  if (!query) {
    await using transactionQuery = await beginTransaction()
    await recordMembershipEntitlementEffects(effects, transactionQuery)
    await transactionQuery.commit()
    return
  }
  await query(buildMembershipEntitlementEffectsInsert(effects))
}

export function buildMembershipEntitlementEffectsInsert(
  effects: readonly { membershipChangeId: string; userId: string }[],
) {
  return sql`/* recordMembershipEntitlementEffects */
    INSERT INTO membership_entitlement_effects (membership_change_id, user_id)
    SELECT input.change_id, input.user_id
    FROM unnest(
      ${effects.map(effect => effect.membershipChangeId)}::uuid[],
      ${effects.map(effect => effect.userId)}::uuid[]
    ) AS input(change_id, user_id)
    ORDER BY input.change_id
    ON CONFLICT (membership_change_id) DO NOTHING`
}

export async function claimPendingMembershipEntitlementEffects(
  batchSize = getMembershipWorkLimit('entitlement_effect_batch_size'),
  options: QueryOptions = {},
): Promise<MembershipEntitlementEffect[]> {
  const deliveryClaimToken = crypto.randomUUID()
  // The single-ID array comparison lets the ordered input drive one index probe per ID.
  // An equality join can instead scan a wider target range before matching those IDs.
  const { rows } = await write<{
    id: string
    user_id: string
    delivery_claim_token: string
  }>(
    sql`/* claimPendingMembershipEntitlementEffects */
      WITH candidates AS (
        SELECT id
        FROM membership_entitlement_effects
        WHERE delivered_at IS NULL
          AND (delivery_claimed_at IS NULL
            OR delivery_claimed_at < CURRENT_TIMESTAMP - make_interval(secs => ${DELIVERY_CLAIM_TTL_SECONDS}))
        ORDER BY id
        LIMIT LEAST(${batchSize}::bigint, ${membershipAdditionalWorkMaxValues.entitlement_effect_batch_size})
      )
      UPDATE membership_entitlement_effects effect
      SET delivery_claim_token = ${deliveryClaimToken},
          delivery_claimed_at = CURRENT_TIMESTAMP
      FROM (
        SELECT id FROM unnest(ARRAY(SELECT id FROM candidates ORDER BY id)) AS picked(id)
        LIMIT LEAST(${batchSize}::bigint, ${membershipAdditionalWorkMaxValues.entitlement_effect_batch_size})
      ) AS selected
      WHERE effect.id = ANY(ARRAY[selected.id])
        AND effect.delivered_at IS NULL
        AND (effect.delivery_claimed_at IS NULL
          OR effect.delivery_claimed_at < CURRENT_TIMESTAMP - make_interval(secs => ${DELIVERY_CLAIM_TTL_SECONDS}))
      RETURNING effect.id, effect.user_id, effect.delivery_claim_token`,
    options,
  )
  return rows.map(row => ({
    id: row.id,
    userId: row.user_id,
    deliveryClaimToken: row.delivery_claim_token,
  }))
}

export async function completeMembershipEntitlementEffects(
  effects: readonly MembershipEntitlementEffect[],
  { query }: { query?: TransactionQuery } = {},
): Promise<number> {
  if (effects.length === 0) return 0
  const statement = sql`/* completeMembershipEntitlementEffects */
    UPDATE membership_entitlement_effects effect
    SET delivered_at = CURRENT_TIMESTAMP,
        delivery_claim_token = NULL,
        delivery_claimed_at = NULL
    FROM unnest(
      ${effects.map(item => item.id)}::uuid[],
      ${effects.map(item => item.deliveryClaimToken)}::text[]
    ) AS claimed(id, delivery_claim_token)
    WHERE effect.id = claimed.id
      AND effect.delivered_at IS NULL
      AND effect.delivery_claim_token = claimed.delivery_claim_token
    RETURNING effect.id`
  return runWithTransaction(query, async transaction => {
    const { rows } = await transaction(statement)
    return rows.length
  })
}

/**
 * Delivers claimed durable effects. Completion is intentionally last: an interruption after either
 * idempotent downstream operation leaves the effect reclaimable until both effects have converged.
 */
export async function deliverPendingMembershipEntitlementEffects(
  batchSize = getMembershipWorkLimit('entitlement_effect_batch_size'),
): Promise<number> {
  const effects = await claimPendingMembershipEntitlementEffects(batchSize)
  if (effects.length === 0) return 0

  const userIds = [...new Set(effects.map(effect => effect.userId))]
  await markJwtStaleBatch(userIds)
  await enqueueBulkRecalculateUserVoteWeight(userIds, true)
  return completeMembershipEntitlementEffects(effects)
}
