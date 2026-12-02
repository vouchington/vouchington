import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { createMonthlyPartitions } from '@vouchington/postgres/partitions'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import type { StripeMembershipApplicationContext } from '../../services/memberships/create-types.mts'
import { getMembershipRefundTargetByStripeSubscriptionId } from '../../services/memberships/refunds/source-lookup.mts'

export async function releaseMembershipSourceForRebindForTest(
  membershipSourceId: string,
  releasedAt?: Date | string,
): Promise<{ boundAt: Date; releasedAt: Date }> {
  await using transaction = await beginTransaction()
  await transaction(sql`/* releaseMembershipSourceForRebindForTest:projection */
    DELETE FROM memberships WHERE membership_source_id = ${membershipSourceId}`)
  const { rows } = await transaction(sql`/* releaseMembershipSourceForRebindForTest:binding */
    UPDATE membership_lineage_bindings binding
    SET released_at = COALESCE(${releasedAt ?? null}::timestamptz, CURRENT_TIMESTAMP),
        release_reason = 'account_hard_deleted'
    FROM membership_sources source
    WHERE source.id = ${membershipSourceId}
      AND binding.membership_provider_lineage_id = source.membership_provider_lineage_id
      AND binding.released_at IS NULL
    RETURNING binding.bound_at, binding.released_at`)
  await transaction(sql`/* releaseMembershipSourceForRebindForTest:source */
    UPDATE membership_sources SET user_id = NULL WHERE id = ${membershipSourceId}`)
  const binding = rows[0] as { bound_at: Date; released_at: Date }
  await transaction.commit()
  return { boundAt: binding.bound_at, releasedAt: binding.released_at }
}

export async function createMembershipBindingForRebindForTest(
  membershipSourceId: string,
  userId: string,
  boundAt: Date,
): Promise<void> {
  await write(sql`/* createMembershipBindingForRebindForTest */
    INSERT INTO membership_lineage_bindings (
      membership_provider_lineage_id, user_id, bound_at
    )
    SELECT source.membership_provider_lineage_id, ${userId}, ${boundAt}
    FROM membership_sources source
    WHERE source.id = ${membershipSourceId}
      AND source.membership_provider_lineage_id IS NOT NULL`)
}

export async function deleteTestMembershipProjectionForRefundSource(
  sourceId: string,
): Promise<void> {
  await write(sql`/* deleteTestMembershipProjectionForRefundSource */
    DELETE FROM memberships WHERE membership_source_id = ${sourceId}`)
}

export async function insertTestRefundSourceBoundaryChange(options: {
  sourceId: string
  userId: string
  at: Date
  stripeEventId?: string
}): Promise<{ targetId: string; membershipId: string }> {
  await using transaction = await beginTransaction()
  const id = uuidv7({ msecs: options.at.getTime() })
  if (options.stripeEventId) {
    await transaction(sql`/* insertTestRefundSourceReplayKey */
      INSERT INTO membership_change_replay_keys (id, stripe_event_id)
      VALUES (${id}, ${options.stripeEventId})`)
  }
  const { rows } = await transaction<{ targetId: string; membershipId: string }>(sql`
    /* insertTestRefundSourceBoundaryChange */
    WITH identity AS (
      INSERT INTO retained_membership_identities (id) VALUES (uuidv7()) RETURNING id
    )
    INSERT INTO membership_changes (id, membership_id, user_id, membership_source_id, change_type, membership_change_replay_key_id)
    SELECT ${id}, identity.id, ${options.userId}, ${options.sourceId}, 'source_observed',
      ${options.stripeEventId ? id : null}::uuid FROM identity
    RETURNING id AS "targetId", membership_id AS "membershipId"`)
  await transaction(sql`/* recordTestRefundSourceBoundaryAttribution */
    SELECT fn_record_membership_refund_attributions(ARRAY[${rows[0]!.targetId}]::uuid[])`)
  await transaction.commit()
  return rows[0]!
}

export async function createTestMembershipHistoryMonth(month: Date): Promise<void> {
  await createMonthlyPartitions(write, {
    tables: [{ table: 'membership_changes', pastMonths: 0, futureMonths: 0 }],
    baseDate: month,
  })
}

export async function insertMembershipSourceDuringRetirementForTest(
  query: TransactionQuery,
  userId: string,
): Promise<void> {
  await query(sql`/* insertMembershipSourceDuringRetirementForTest */
    INSERT INTO membership_sources (user_id, source_kind) VALUES (${userId}, 'admin_grant')`)
}

/** Runs the refund target lookup under a transaction-local session timezone, then rolls it back. */
export async function getTestMembershipRefundTargetInTimeZone(
  subscriptionId: string,
  providerEnvironment: 'test' | 'production',
  originatedAt: Date,
  timeZone: 'America/Los_Angeles' | 'UTC',
  applicationContext?: StripeMembershipApplicationContext,
) {
  await using transaction = await beginTransaction()
  await transaction(sql`/* getTestMembershipRefundTargetInTimeZone */
    SELECT set_config('TimeZone', ${timeZone}, true)`)
  return await getMembershipRefundTargetByStripeSubscriptionId(
    subscriptionId,
    providerEnvironment,
    originatedAt,
    applicationContext,
    transaction,
  )
}
